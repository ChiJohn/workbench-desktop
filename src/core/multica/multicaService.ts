import type {
  MulticaAgent,
  MulticaComment,
  MulticaDispatchRequest,
  MulticaDispatchResult,
  MulticaIssue,
  MulticaIssueDetail,
  MulticaLocalCatalog,
  MulticaOverview,
  MulticaPrefs,
  MulticaProjectSyncResult,
  MulticaWebProjects,
  MulticaProject,
  MulticaRuntime,
  MulticaWorkspace,
  TapdKind
} from '../../shared/types'
import { localDirectoryMode } from '../../shared/localDirectory'
import { DEFAULT_MULTICA_WEB_URL, multicaIssuePage } from '../../shared/multicaWeb'
import { formatDate } from '../../shared/reportPeriod'
import { mapLimit } from '../concurrency'
import { AppError } from '../result'
import { matchProjects, type RawProject, type RepoRef } from './projectMatch'
import { planLocalDirectories, pickLocalDaemonId, type LocalDirectoryResource } from './localDirectory'
import { planProjectSync } from './projectSync'

export const MULTICA_WEB = 'https://multica.ai'
export const OPEN_STATUSES = ['in_progress', 'in_review', 'blocked', 'todo', 'backlog'] as const

const META_TTL_MS = 5 * 60_000
const PAGE_SIZE = 100
const MAX_PAGES = 20
const CONCURRENCY = 3
const MAX_CONCLUSIONS = 30
const ISSUE_FIELDS = 'id,identifier,title,status,assignee_type,assignee_id,project_id,updated_at,metadata'
const DEFAULT_WORKSPACE = 'jinbi'
const KIND_LABELS: Record<TapdKind, string> = { story: '需求', bug: '缺陷', task: '任务' }
const ASSIGNEE_FALLBACK: Record<string, string> = { member: '成员', squad: '小队', agent: '智能体' }

export type MulticaDoneIssue = MulticaIssue & { conclusion: string | null }

const SUMMARY_MAX = 200
const HEADING = /^#{1,6}\s+/

/** 第一段正文（跳过标题行），都是标题时取第一个标题 */
function summaryOf(text: string): string | null {
  const paragraphs = text.split(/\n\s*\n/)
  const body = paragraphs
    .map((p) =>
      p
        .split('\n')
        .filter((l) => !HEADING.test(l.trim()))
        .join(' ')
        .trim()
    )
    .find(Boolean)
  const summary = body ?? paragraphs[0]?.trim().replace(HEADING, '') ?? ''
  return summary ? summary.slice(0, SUMMARY_MAX) : null
}

export interface MulticaCliLike {
  json<T>(args: string[], opts?: { workspaceId?: string; cwd?: string; profile?: string }): Promise<T>
  withTempFile<T>(content: string, fn: (name: string, cwd: string) => Promise<T>): Promise<T>
}

type RawIssue = {
  id: string
  identifier: string
  title: string
  status: string
  assignee_type?: string | null
  assignee_id?: string | null
  project_id?: string | null
  updated_at: string
  metadata?: Record<string, unknown> | null
  description?: string | null
}
type RawComment = { id: string; author_type: string; author_id: string; content: string; created_at: string }
type RawAgent = { id: string; name: string; archived_at?: string | null }
type RawRuntime = {
  id: string
  name: string
  provider: string
  status: string
  daemon_id?: string | null
  runtime_mode?: string
}
type RawDaemon = { status?: string; daemon_id?: string; running_task_count?: number }
type IssuePage = { issues: RawIssue[]; has_more?: boolean }

interface Meta {
  at: number
  workspace: MulticaWorkspace
  workspaces: MulticaWorkspace[]
  rawProjects: RawProject[]
  agents: MulticaAgent[]
  rawRuntimes: RawRuntime[]
}

interface Context {
  workspace: MulticaWorkspace
  agents: Map<string, string>
  projects: Map<string, MulticaProject>
}

export interface MulticaServiceDeps {
  repos: () => RepoRef[]
  prefs: () => MulticaPrefs
  now?: () => number
  /** 内嵌页面所在的 Multica profile。传入页面地址时按那一页判断，缺省沿用 CLI 默认 profile。 */
  webProfile?: (pageUrl?: string) => string | undefined
}

function inlineDispatchCode(value: string): string {
  const ticks = value.match(/`+/g) ?? []
  const delimiter = '`'.repeat(1 + Math.max(0, ...ticks.map((run) => run.length)))
  return ticks.length ? `${delimiter} ${value} ${delimiter}` : `\`${value}\``
}

export function dispatchDescription(input: {
  repoPath: string | null
  branch?: string | null
  branchNote?: string
  worktreeNote?: { cwd: string; branch: string | null }
  kind: TapdKind
  url: string
  body: string
}): string {
  const parts = []
  if (input.repoPath) parts.push(`## 仓库\n\n\`${input.repoPath}\``)
  const note = input.branchNote?.replace(/[\r\n]+/g, ' ').trim()
  if (input.worktreeNote) {
    const { cwd, branch } = input.worktreeNote
    parts.push(
      `## 工作树备注\n\n本地工作树：${inlineDispatchCode(cwd)}\n\n任务分支：${inlineDispatchCode(branch ?? '分离 HEAD')}` +
      '\n\n此备注不会更改 Multica 的执行目录或工作树。请先核对目录和分支；如果该目录不可访问或环境不符，先确认再修改代码。'
    )
  } else if (note) {
    parts.push(`## 分支备注\n\n${inlineDispatchCode(note)}\n\n这是本次任务的目标分支提示，不会更改 Multica 的执行目录或工作树。请先核对当前分支，不一致时先确认再修改代码。`)
  } else if (input.branch) {
    parts.push(`## 分支\n\n\`${input.branch}\``)
  }
  parts.push(`## 来源\n\nTAPD ${KIND_LABELS[input.kind]}：${input.url}`)
  parts.push(`## 描述\n\n${input.body.trim() || '（TAPD 正文为空）'}`)
  return `${parts.join('\n\n')}\n`
}

const normalizeText = (s: string | null | undefined) => (s ?? '').replace(/\r\n/g, '\n').trim()

export class MulticaService {
  private meta: Meta | null = null

  constructor(
    private readonly cli: MulticaCliLike,
    private readonly deps: MulticaServiceDeps
  ) {}

  reset(): void {
    this.meta = null
  }

  async overview(force: boolean): Promise<MulticaOverview> {
    if (force) this.meta = null
    const meta = await this.loadMeta()
    const ctx = this.context(meta)
    const wsId = meta.workspace.id
    const [daemon, issueLists] = await Promise.all([
      this.cli.json<RawDaemon>(['daemon', 'status']).catch(() => null),
      mapLimit(OPEN_STATUSES, CONCURRENCY, (status) => this.listIssues(wsId, ['--status', status]))
    ])
    const runtimes: MulticaRuntime[] = daemon?.daemon_id
      ? meta.rawRuntimes
          .filter((r) => r.daemon_id === daemon.daemon_id)
          .map((r) => ({ id: r.id, name: r.name, provider: r.provider, online: r.status === 'online' }))
      : []
    return {
      workspace: meta.workspace,
      workspaces: meta.workspaces,
      daemon: daemon ? { running: daemon.status === 'running', runningTasks: daemon.running_task_count ?? 0 } : null,
      runtimes,
      agents: meta.agents,
      projects: [...ctx.projects.values()],
      issues: issueLists.flat().map((raw) => this.toIssue(raw, ctx)),
      fetchedAt: (this.deps.now ?? Date.now)()
    }
  }

  async issue(id: string, pageUrl?: string): Promise<Omit<MulticaIssueDetail, 'card'>> {
    const { opts, ctx } = await this.scope(pageUrl)
    const [raw, rawComments] = await Promise.all([
      this.cli.json<RawIssue>(['issue', 'get', id], opts),
      this.cli.json<RawComment[]>(['issue', 'comment', 'list', id, '--compact'], opts)
    ])
    const comments: MulticaComment[] = [...(rawComments ?? [])]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => ({
        id: c.id,
        authorType: c.author_type,
        authorName: (c.author_type === 'agent' && ctx.agents.get(c.author_id)) || ASSIGNEE_FALLBACK[c.author_type] || c.author_type,
        content: normalizeText(c.content),
        createdAt: c.created_at
      }))
    const conclusion = [...comments].reverse().find((c) => c.authorType === 'agent')?.content ?? null
    return { issue: this.toIssue(raw, ctx), description: normalizeText(raw.description), comments, conclusion }
  }

  async project(projectId: string): Promise<MulticaProject | null> {
    return this.context(await this.loadMeta()).projects.get(projectId) ?? null
  }

  async localIssueRepo(id: string): Promise<string | null> {
    const { opts, ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    const raw = await this.cli.json<RawIssue>(['issue', 'get', id], opts)
    return this.localIssue(raw, ctx).repoId
  }

  /** 内嵌页面所在服务上的项目。传入页面地址时跟这一页同一台，否则用设置里的地址。 */
  async webProjects(pageUrl?: string): Promise<MulticaWebProjects> {
    const profile = this.deps.webProfile?.(pageUrl)
    const call = profile ? { profile } : {}
    const workspaces = (await this.cli.json<MulticaWorkspace[]>(['workspace', 'list', '--full-id'], call)) ?? []
    const wanted = this.deps.prefs().workspaceId
    const workspace =
      workspaces.find((item) => item.id === wanted) ??
      workspaces.find((item) => item.slug === DEFAULT_WORKSPACE || item.name === DEFAULT_WORKSPACE) ??
      workspaces[0]
    if (!workspace) return { slug: DEFAULT_WORKSPACE, projects: [] }
    const raw = (await this.cli.json<RawProject[]>(['project', 'list'], { ...call, workspaceId: workspace.id })) ?? []
    const matches = matchProjects(raw, this.deps.repos(), this.deps.prefs().projectMap ?? {})
    return {
      slug: workspace.slug,
      projects: raw.map((item) => {
        const match = matches.get(item.id) ?? { repoId: null, matchedBy: null }
        return { id: item.id, title: item.title, ...match }
      })
    }
  }

  /** 内嵌页面上未完成的任务，以及刚完成、还没回填的任务。和 webProjects 同一台服务。 */
  async webIssues(pageUrl?: string): Promise<MulticaIssue[]> {
    const { opts, ctx } = await this.scope(pageUrl)
    const lists = await mapLimit([...OPEN_STATUSES, 'done'], CONCURRENCY, (status) =>
      this.listIssues(opts.workspaceId, ['--status', status], opts.profile)
    )
    return lists.flat().map((raw) => this.toIssue(raw, ctx))
  }

  /** 把工作台仓库同步到当前工作区：缺项目则新建，描述里缺仓库路径则补上，并按设置挂上本地目录。 */
  async syncProjects(): Promise<MulticaProjectSyncResult> {
    const meta = await this.loadMeta()
    const plan = planProjectSync(meta.rawProjects, this.deps.repos(), this.deps.prefs().projectMap ?? {})
    const created: { title: string }[] = []
    const updated: { title: string }[] = []
    const failed: { title: string; message: string }[] = []
    const createdIds = new Map<string, string>()
    const workspaceId = meta.workspace.id
    for (const item of [...plan.create, ...plan.update]) {
      const args = item.projectId
        ? ['project', 'update', item.projectId, '--description', item.description]
        : ['project', 'create', '--title', item.title, '--description', item.description]
      try {
        const raw = await this.cli.json<{ id?: string }>(args, { workspaceId })
        if (item.projectId) updated.push({ title: item.title })
        else {
          created.push({ title: item.title })
          if (raw?.id) createdIds.set(item.repoId, raw.id)
        }
      } catch (e) {
        failed.push({ title: item.title, message: e instanceof Error ? e.message : String(e) })
      }
    }
    const directories = await this.syncLocalDirectories(workspaceId, plan.folders, createdIds, meta.rawRuntimes, failed)
    this.reset()
    return { created, updated, unchanged: plan.unchanged, unavailable: plan.unavailable, failed, directories }
  }

  private async syncLocalDirectories(
    workspaceId: string,
    folders: { repoId: string; title: string; repoPath: string; projectId?: string }[],
    createdIds: Map<string, string>,
    runtimes: RawRuntime[],
    failed: { title: string; message: string }[]
  ): Promise<MulticaProjectSyncResult['directories']> {
    const prefs = this.deps.prefs()
    const fallback = localDirectoryMode(prefs.localDirectoryMode)
    const overrides = prefs.localDirectoryModes ?? {}
    const links = folders.flatMap((folder) => {
      const projectId = folder.projectId ?? createdIds.get(folder.repoId)
      if (!projectId) return []
      return [{ projectId, title: folder.title, repoPath: folder.repoPath, mode: localDirectoryMode(overrides[projectId] ?? fallback) }]
    })
    const empty = { added: 0, updated: 0, unchanged: 0 }
    if (links.length === 0) return empty
    const daemonId = pickLocalDaemonId(runtimes)
    if (!daemonId) return { ...empty, skipped: '没有在线的本机守护进程，本地目录没有挂上' }
    const resources: Record<string, LocalDirectoryResource[]> = {}
    await mapLimit(links, CONCURRENCY, async (link) => {
      try {
        const listed = await this.cli.json<unknown>(['project', 'resource', 'list', link.projectId], { workspaceId })
        resources[link.projectId] = Array.isArray(listed) ? (listed as LocalDirectoryResource[]) : []
      } catch (e) {
        failed.push({ title: link.title, message: e instanceof Error ? e.message : String(e) })
      }
    })
    const ready = links.filter((link) => resources[link.projectId])
    const planned = planLocalDirectories({ links: ready, resources, daemonId, mode: fallback })
    let added = 0
    let updated = 0
    for (const item of planned.add) {
      try {
        await this.cli.json(
          [
            'project',
            'resource',
            'add',
            item.projectId,
            '--type',
            'local_directory',
            '--daemon-id',
            daemonId,
            '--local-path',
            item.repoPath,
            '--execution-mode',
            item.mode
          ],
          { workspaceId }
        )
        added += 1
      } catch (e) {
        failed.push({ title: item.title, message: e instanceof Error ? e.message : String(e) })
      }
    }
    for (const item of planned.update) {
      if (!item.resourceId) continue
      try {
        await this.cli.json(
          [
            'project',
            'resource',
            'update',
            item.projectId,
            item.resourceId,
            '--daemon-id',
            daemonId,
            '--local-path',
            item.repoPath,
            '--execution-mode',
            item.mode
          ],
          { workspaceId }
        )
        updated += 1
      } catch (e) {
        failed.push({ title: item.title, message: e instanceof Error ? e.message : String(e) })
      }
    }
    return { added, updated, unchanged: planned.unchanged }
  }

  async findByTapd(tapdKey: string): Promise<MulticaIssue | null> {
    const { opts, ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    const page = await this.cli.json<IssuePage>(
      ['issue', 'list', '--metadata', `tapd_key=${tapdKey}`, '--limit', '5', '--fields', ISSUE_FIELDS],
      opts
    )
    const raw = page?.issues?.[0]
    return raw ? this.localIssue(raw, ctx) : null
  }

  async dispatch(req: MulticaDispatchRequest, description: string): Promise<MulticaDispatchResult> {
    const existing = await this.findByTapd(req.tapdKey)
    if (existing) throw new AppError('MULTICA_ALREADY_DISPATCHED', `已经派过单：${existing.identifier}`)
    if (req.issueId) return this.attachToIssue(req.issueId, req.tapdKey, description)
    const { opts, ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    const raw = await this.cli.withTempFile(description, (name, cwd) =>
      this.cli.json<RawIssue>(
        [
          'issue',
          'create',
          '--title',
          req.title,
          '--description-file',
          name,
          ...(req.projectId ? ['--project', req.projectId] : []),
          ...(req.agentId ? ['--assignee-id', req.agentId] : [])
        ],
        { ...opts, cwd }
      )
    )
    const issue = this.localIssue({ ...raw, metadata: { ...raw.metadata, tapd_key: req.tapdKey } }, ctx)
    try {
      await this.cli.json(['issue', 'metadata', 'set', raw.id, '--key', 'tapd_key', '--value', req.tapdKey, '--type', 'string'], opts)
      return { issue }
    } catch {
      return { issue, warning: `已创建 ${raw.identifier}，但未写入 TAPD 关联，之后无法按 TAPD 单号去重` }
    }
  }

  /** 把 TAPD 挂到已有任务：写入 tapd_key，并把派单正文评论上去。不改指派和项目。 */
  private async attachToIssue(issueId: string, tapdKey: string, description: string): Promise<MulticaDispatchResult> {
    const { opts, ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    const raw = await this.cli.json<RawIssue>(['issue', 'get', issueId], opts)
    const linked = raw.metadata?.tapd_key
    if (typeof linked === 'string' && linked) {
      if (linked !== tapdKey) throw new AppError('MULTICA_ISSUE_LINKED', `${raw.identifier} 已经关联了另一张 TAPD 单`)
      throw new AppError('MULTICA_ALREADY_DISPATCHED', `已经派过单：${raw.identifier}`)
    }
    const issue = this.localIssue({ ...raw, metadata: { ...raw.metadata, tapd_key: tapdKey } }, ctx)
    let warning: string | undefined
    try {
      await this.cli.json(['issue', 'metadata', 'set', raw.id, '--key', 'tapd_key', '--value', tapdKey, '--type', 'string'], opts)
    } catch {
      warning = `已写到 ${raw.identifier} 的评论，但未写入 TAPD 关联，之后无法按 TAPD 单号找到这张单`
    }
    try {
      await this.comment(issueId, description, DEFAULT_MULTICA_WEB_URL)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new AppError('MULTICA_COMMENT_FAILED', `${raw.identifier} 已关联这张 TAPD，评论没有写上：${message}`)
    }
    return { issue, warning }
  }

  /** 本机 Docker 上的工作区、项目和智能体。待办派单固定走这里，不跟当前打开的云端页面。 */
  async localCatalog(): Promise<MulticaLocalCatalog> {
    const { ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    return {
      workspace: ctx.workspace,
      agents: [...ctx.agents].map(([id, name]) => ({ id, name })),
      projects: [...ctx.projects.values()]
    }
  }

  /** 手动待办派单：建在本机 Multica，不写 TAPD 关联 */
  async createIssue(input: { title: string; description: string; projectId: string | null; agentId: string | null }): Promise<MulticaIssue> {
    const { opts, ctx } = await this.scope(DEFAULT_MULTICA_WEB_URL)
    const raw = await this.cli.withTempFile(input.description, (name, cwd) =>
      this.cli.json<RawIssue>(
        [
          'issue',
          'create',
          '--title',
          input.title,
          '--description-file',
          name,
          ...(input.projectId ? ['--project', input.projectId] : []),
          ...(input.agentId ? ['--assignee-id', input.agentId] : [])
        ],
        { ...opts, cwd }
      )
    )
    const issue = this.toIssue(raw, ctx)
    return { ...issue, url: multicaIssuePage(DEFAULT_MULTICA_WEB_URL, issue.identifier, ctx.workspace.slug) }
  }

  async comment(id: string, text: string, pageUrl?: string): Promise<void> {
    const { opts, ctx } = await this.scope(pageUrl)
    const raw = await this.cli.json<RawIssue>(['issue', 'get', id], opts)
    const agentName = raw.assignee_type === 'agent' && raw.assignee_id ? ctx.agents.get(raw.assignee_id) : undefined
    const body = agentName ? `${text.trim()}\n\n[@${agentName}](mention://agent/${raw.assignee_id})` : text.trim()
    await this.cli.withTempFile(body, (name, cwd) =>
      this.cli.json(['issue', 'comment', 'add', id, '--content-file', name], { ...opts, cwd })
    )
  }

  async complete(id: string, pageUrl?: string): Promise<void> {
    const { opts } = await this.scope(pageUrl)
    await this.cli.json(['issue', 'status', id, 'done', '--no-start'], opts)
  }

  /** 把本机任务标为完成。已经完成时不动，返回 null。 */
  async closeLocal(id: string): Promise<string | null> {
    const detail = await this.issue(id, DEFAULT_MULTICA_WEB_URL)
    if (detail.issue.status === 'done') return null
    await this.complete(detail.issue.id, DEFAULT_MULTICA_WEB_URL)
    return detail.issue.identifier
  }

  /** 按 TAPD 单号找到本机任务并标为完成。没有关联或已经完成时返回 null。 */
  async closeByTapd(tapdKey: string): Promise<string | null> {
    const linked = await this.findByTapd(tapdKey)
    if (!linked || linked.status === 'done') return null
    await this.complete(linked.id, DEFAULT_MULTICA_WEB_URL)
    return linked.identifier
  }

  /** 时间段（本地日期，含首尾）内完成的 issue，按更新时间倒序，附最后一条智能体评论的第一段 */
  async doneBetween(range: { start: string; end: string }): Promise<MulticaDoneIssue[]> {
    const meta = await this.loadMeta()
    const ctx = this.context(meta)
    const wsId = meta.workspace.id
    const raws = (await this.listIssues(wsId, ['--status', 'done']))
      .filter((r) => {
        const day = formatDate(new Date(r.updated_at))
        return day >= range.start && day <= range.end
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    const conclusions = await mapLimit(raws.slice(0, MAX_CONCLUSIONS), CONCURRENCY, async (r) => {
      const comments = (await this.cli.json<RawComment[]>(['issue', 'comment', 'list', r.id, '--compact'], { workspaceId: wsId }).catch(() => null)) ?? []
      const last = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at)).reverse().find((c) => c.author_type === 'agent')
      return last ? summaryOf(normalizeText(last.content)) : null
    })
    return raws.map((r, i) => ({ ...this.toIssue(r, ctx), conclusion: conclusions[i] ?? null }))
  }

  private async listIssues(workspaceId: string, filter: string[], profile?: string): Promise<RawIssue[]> {
    const all: RawIssue[] = []
    const opts = profile ? { workspaceId, profile } : { workspaceId }
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await this.cli.json<IssuePage>(
        ['issue', 'list', ...filter, '--limit', String(PAGE_SIZE), '--offset', String(page * PAGE_SIZE), '--fields', ISSUE_FIELDS],
        opts
      )
      all.push(...(res?.issues ?? []))
      if (!res?.has_more) break
    }
    return all
  }

  private async loadMeta(): Promise<Meta> {
    const now = (this.deps.now ?? Date.now)()
    const wanted = this.deps.prefs().workspaceId
    if (this.meta && now - this.meta.at < META_TTL_MS && (!wanted || this.meta.workspace.id === wanted)) return this.meta
    const workspaces = (await this.cli.json<MulticaWorkspace[]>(['workspace', 'list', '--full-id'])) ?? []
    const workspace =
      workspaces.find((w) => w.id === wanted) ?? workspaces.find((w) => w.slug === DEFAULT_WORKSPACE || w.name === DEFAULT_WORKSPACE) ?? workspaces[0]
    if (!workspace) throw new AppError('MULTICA_NO_WORKSPACE', 'multica 账号下没有工作区')
    const opts = { workspaceId: workspace.id }
    const [rawProjects, rawAgents, rawRuntimes] = await Promise.all([
      this.cli.json<RawProject[]>(['project', 'list'], opts),
      this.cli.json<RawAgent[]>(['agent', 'list'], opts),
      this.cli.json<RawRuntime[]>(['runtime', 'list'], opts)
    ])
    this.meta = {
      at: now,
      workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug },
      workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, slug: w.slug })),
      rawProjects: rawProjects ?? [],
      agents: (rawAgents ?? []).filter((a) => !a.archived_at).map((a) => ({ id: a.id, name: a.name })),
      rawRuntimes: rawRuntimes ?? []
    }
    return this.meta
  }

  /** 没有页面地址时用命令行默认服务。有地址时用正在显示的那一台，避免本机页面拿云端任务。 */
  private async scope(pageUrl?: string): Promise<{ opts: { workspaceId: string; profile?: string }; ctx: Context }> {
    if (!pageUrl) {
      const meta = await this.loadMeta()
      return { opts: { workspaceId: meta.workspace.id }, ctx: this.context(meta) }
    }
    const profile = this.deps.webProfile?.(pageUrl)
    const call = profile ? { profile } : {}
    const workspaces = (await this.cli.json<MulticaWorkspace[]>(['workspace', 'list', '--full-id'], call)) ?? []
    const wanted = this.deps.prefs().workspaceId
    const workspace =
      workspaces.find((item) => item.id === wanted) ??
      workspaces.find((item) => item.slug === DEFAULT_WORKSPACE || item.name === DEFAULT_WORKSPACE) ??
      workspaces[0]
    if (!workspace) throw new AppError('MULTICA_NO_WORKSPACE', 'multica 账号下没有工作区')
    const opts = { ...call, workspaceId: workspace.id }
    const [rawProjects, rawAgents] = await Promise.all([
      this.cli.json<RawProject[]>(['project', 'list'], opts),
      this.cli.json<RawAgent[]>(['agent', 'list'], opts)
    ])
    const matches = matchProjects(rawProjects ?? [], this.deps.repos(), this.deps.prefs().projectMap ?? {})
    const projects = new Map<string, MulticaProject>(
      (rawProjects ?? []).map((item) => {
        const match = matches.get(item.id) ?? { repoId: null, matchedBy: null }
        return [item.id, { id: item.id, title: item.title, ...match }]
      })
    )
    return {
      opts,
      ctx: {
        workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug },
        agents: new Map((rawAgents ?? []).filter((agent) => !agent.archived_at).map((agent) => [agent.id, agent.name])),
        projects
      }
    }
  }

  /** 项目对应依赖仓库映射和手工设置，每次现算 */
  private context(meta: Meta): Context {
    const matches = matchProjects(meta.rawProjects, this.deps.repos(), this.deps.prefs().projectMap ?? {})
    const projects = new Map<string, MulticaProject>(
      meta.rawProjects.map((p) => {
        const m = matches.get(p.id) ?? { repoId: null, matchedBy: null }
        return [p.id, { id: p.id, title: p.title, ...m }]
      })
    )
    return { workspace: meta.workspace, agents: new Map(meta.agents.map((a) => [a.id, a.name])), projects }
  }

  /** TAPD 派单和去重固定落在本机 Multica，打开链接也指向本机页面 */
  private localIssue(raw: RawIssue, ctx: Context): MulticaIssue {
    const issue = this.toIssue(raw, ctx)
    return { ...issue, url: multicaIssuePage(DEFAULT_MULTICA_WEB_URL, issue.identifier, ctx.workspace.slug) }
  }

  private toIssue(raw: RawIssue, ctx: Context): MulticaIssue {
    const type = (raw.assignee_type ?? null) as MulticaIssue['assigneeType']
    const project = raw.project_id ? ctx.projects.get(raw.project_id) : undefined
    const tapdKey = raw.metadata?.tapd_key
    return {
      id: raw.id,
      identifier: raw.identifier,
      title: raw.title,
      status: raw.status,
      assigneeType: type,
      assigneeId: raw.assignee_id ?? null,
      assigneeName: type ? ((type === 'agent' && raw.assignee_id && ctx.agents.get(raw.assignee_id)) || ASSIGNEE_FALLBACK[type]) : null,
      projectId: raw.project_id ?? null,
      projectTitle: project?.title ?? null,
      repoId: project?.repoId ?? null,
      updatedAt: raw.updated_at,
      url: `${MULTICA_WEB}/${ctx.workspace.slug}/issues/${raw.identifier}`,
      tapdKey: typeof tapdKey === 'string' ? tapdKey : null
    }
  }
}
