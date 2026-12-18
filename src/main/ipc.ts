import { app, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { loadTapdImage } from '../core/tapd/previewImage'
import { AlignController, appendAlign } from './align'
import { stopOcrService } from './paddleRecognize'
import { mcpSnippet } from '../core/align/mcpSnippet'
import { buildCommitPrompt, cleanCommitMessage } from '../core/git/commitPrompt'
import { readVaultPrefsBackup, VAULT_PREFS_REL } from '../core/prefs/vaultBackup'
import { ReportWriterRunner, resolveWriter } from '../core/report/writer'
import { killTree } from '../core/runner/killTree'
import { createCard, findCard, findCardBy, backfillCard, backfillEvidence, projectLabel } from '../core/tasks/taskCard'
import {
  buildTerminalAiLaunchLine,
  knowledgeDispatchQuery,
  recordTerminalDispatch,
  renderKnowledgeDispatchContext,
  upsertVaultTerminalTaskCard
} from '../core/tasks/terminalDispatch'
import { TerminalBindingStore, TerminalTargetService } from '../core/tasks/terminalTarget'
import { TerminalLaunchSessions } from '../core/tasks/terminalLaunch'
import { mapLimit } from '../core/concurrency'
import { desktopExe, multicaRuntimeEnv, resolveCliPath } from '../core/multica/multicaCli'
import { execCommand } from '../core/exec'
import { detectWechatCli } from '../core/release/devtoolsPath'
import { cursorAgentInstalled, hostTools } from '../core/setup/hostTools'
import { dispatchDescription } from '../core/multica/multicaService'
import { resolveRepoPath } from '../core/git/worktrees'
import { LocalTaskStore } from '../core/localTask/store'
import { AppError, toErrorInfo, wrap } from '../core/result'
import { DEFAULT_GLOBAL_COMMAND_HOTKEY } from '../shared/commandWindow'
import { multicaPanelUrl } from '../shared/multicaWeb'
import { remoteWebUrl } from '../shared/repoUrl'
import { findMiniprogramRoot, resolveMiniprogramRoot } from '../core/launcher/launcherService'
import { buildReleaseInfo } from '../core/release/releaseInfo'
import { readScripts } from '../core/runner/packageScripts'
import { initVault } from '../core/vault/initVault'
import { detectType } from '../core/registry/detectType'
import { writeProjectLookup } from '../core/lookup/scanRepo'
import { defaultAiSessionRoots, listAiSessions } from '../core/shell/aiSessions'
import { Channels, Events, type FetchAllMap, type StatusMap } from '../shared/ipc'
import { dirsMatch, multicaWorktreeKey } from '../shared/aiTerminal'
import type {
  MulticaCommitRequest,
  MulticaCompleteResult,
  MulticaDispatchRequest,
  MulticaIssueDetail,
  OpenerKind,
  Prefs,
  PrefsPatch,
  Project,
  ReleaseJob,
  ReleaseRequest,
  ReportGenerateRequest,
  ReportKind,
  ReportRange,
  ReportWriter,
  KnowledgeAskRequest,
  KnowledgeDraftRequest,
  KnowledgeSaveRequest,
  AiTool,
  AssistantContext,
  CloneRequest,
  ProjectType,
  LookupResult,
  ProjectWriteRequest,
  ProjectWorktreeCreate,
  ProjectWorktreeOverview,
  ShellOpenOptions,
  TapdBatchResult,
  TapdDetail,
  TapdKind,
  TapdTransitionResult,
  TerminalDispatchRequest,
  TerminalDispatchResult,
  TodoToggleResult,
  HistoryQuery
} from '../shared/types'
import type { HotkeyManager } from './hotkey'
import type { ApifoxPanel } from './apifoxView'
import type { MulticaPanel, ViewBounds } from './multicaView'
import type { ReportController } from './report'
import type { KnowledgeController } from './knowledge'
import { AssistantThreadStore } from '../core/assistant/threads'
import { registerFloatWindows } from './floatWindows'
import { AssistantController } from './assistant'
import type { ProjectAdmin } from '../core/registry/projectAdmin'
import type { RepoClone } from '../core/registry/repoClone'
import type { Services } from './services'
import { CnbController } from './cnb'
import { UaViewerHost } from './uaViewer'
import { todayStamp } from '../core/knowledge/notes'
import { exportDomainInteractionToVault } from '../core/ua/domainDoc'
import { findUaGraph, readUaGraphSummary, readUaGraphSummaryFromDir } from '../core/ua/graphDir'
import { analyzeUaDiffImpact, buildUaDispatchContext } from '../core/ua/graphContext'
import { detectUaClaudePlugin } from '../core/ua/pluginStatus'
import {
  buildUaTerminalLine,
  ensureUaSyncHelper,
  projectVaultUaDir,
  resolveProjectUaLocation,
  stageVaultUaToRepo,
  syncRepoUaToVault
} from '../core/ua/vaultStorage'
import { StickyNoteController } from './stickyNote'
import { ShellHost } from './shell'
import { TodoController } from './todo'
import type { TapdPoller } from './tapdPoller'

const STATUS_CONCURRENCY = 6
const FETCH_CONCURRENCY = 4

export interface IpcDeps {
  services: Services
  hotkey: HotkeyManager
  poller: TapdPoller
  report: ReportController
  knowledge: KnowledgeController
  projects: ProjectAdmin
  clones: RepoClone
  multicaPanel: MulticaPanel
  apifoxPanel: ApifoxPanel
  send(channel: string, payload?: unknown): void
}

function publicPrefs(p: Prefs): Prefs {
  const { tapdTokenEnc: _tapd, apifoxTokenEnc: _apifox, cnbTokenEnc: _cnb, ...rest } = p
  return rest
}

function handle(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (_event, ...args) => wrap(() => fn(...args)))
}

async function closeLocalIssue(run: () => Promise<string | null>): Promise<{ identifier: string | null; warning: string | null }> {
  try {
    return { identifier: await run(), warning: null }
  } catch (error) {
    return { identifier: null, warning: error instanceof Error ? error.message : String(error) }
  }
}

async function availableProjects({ registry }: Services): Promise<Project[]> {
  const { projects } = await registry.current()
  return projects.filter((p) => p.available)
}

export function registerIpc({ services, hotkey, poller, report, knowledge, projects, clones, multicaPanel, apifoxPanel, send }: IpcDeps): void {
  registerFloatWindows()
  const { registry, git, runner, launcher, prefs, release, tapd, tapdToken, apifoxToken, cnbToken, multica } = services
  const shells = new ShellHost(services)
  const userData = app.getPath('userData')
  const terminalTargets = new TerminalTargetService(
    git, new TerminalBindingStore(join(userData, 'terminal-bindings.json')), join(userData, 'task-worktrees')
  )
  const terminalSessions = new TerminalLaunchSessions()
  const align = new AlignController({
    vault: () => prefs.get().vaultPath,
    token: () => apifoxToken.get(),
    detail: (key) => tapd.detail(key),
    project: async (item) => {
      await registry.current().catch(() => null)
      const tapdPrefs = prefs.get().tapd
      const id = item.iterationId ? tapdPrefs?.iterationRepos?.[item.iterationId] : tapdPrefs?.itemRepos?.[item.key]
      return id ? (registry.cachedProjects().find((p) => p.id === id) ?? null) : null
    },
    card: (id) => findCard(prefs.get().vaultPath, id),
    createCard: (item, description, project) => createCard({ vaultPath: prefs.get().vaultPath, project, item, description })
  })
  const repoPath = async (id: string) => {
    const project = await registry.require(id)
    return resolveRepoPath(git, project.repoPath, prefs.get().repos[id]?.worktreePath)
  }
  const checkoutBases = async (registered: string) => {
    const trees = await git.worktrees(registered).catch(() => [])
    return [registered, ...trees.map((tree) => tree.path)]
  }

  handle(Channels.registryList, () => registry.load())

  handle(Channels.gitStatusAll, async (): Promise<StatusMap> => {
    const projects = await availableProjects(services)
    const results = await mapLimit(projects, STATUS_CONCURRENCY, (p) =>
      wrap(async () => git.status(await resolveRepoPath(git, p.repoPath, prefs.get().repos[p.id]?.worktreePath)))
    )
    return Object.fromEntries(projects.map((p, i) => [p.id, results[i]]))
  })
  handle(Channels.gitStatus, async (id: string) => git.status(await repoPath(id)))
  handle(Channels.gitFetchAll, async (): Promise<FetchAllMap> => {
    const projects = await availableProjects(services)
    const results = await mapLimit(projects, FETCH_CONCURRENCY, (p) =>
      wrap(async () => {
        await git.fetch(await resolveRepoPath(git, p.repoPath, prefs.get().repos[p.id]?.worktreePath))
        return null
      })
    )
    return Object.fromEntries(projects.map((p, i) => [p.id, results[i]]))
  })
  handle(Channels.gitFetch, async (id: string) => {
    await git.fetch(await repoPath(id))
    return null
  })
  handle(Channels.gitPull, async (id: string) => {
    await git.pull(await repoPath(id))
    return null
  })
  handle(Channels.gitPush, async (id: string) => {
    await git.push(await repoPath(id))
    return null
  })
  handle(Channels.gitWorktrees, async (id: string) => git.worktrees((await registry.require(id)).repoPath))
  const protectedWorktreePaths = (projects: Project[]) => [
    ...projects.map((project) => project.repoPath),
    ...terminalTargets.boundDirectories(),
    ...shells.list().filter((session) => session.status === 'running').map((session) => session.cwd)
  ]
  handle(Channels.gitWorktreeOverview, async (id: string): Promise<ProjectWorktreeOverview> => {
    const project = await registry.require(id)
    const [{ projects }, trees, refs] = await Promise.all([
      registry.current(), git.worktrees(project.repoPath), git.branches(project.repoPath)
    ])
    const protectedPaths = protectedWorktreePaths(projects)
    const rows = await mapLimit(trees, 4, async (tree, index) => {
      const available = existsSync(tree.path)
      const changes = available ? await git.status(tree.path).then((status) => status.changes, () => null) : null
      const main = index === 0
      const removalBlock = main ? '主工作树不可移除' :
        !available ? '目录不存在' :
        protectedPaths.some((path) => dirsMatch(path, tree.path)) ? '项目、任务或终端正在使用' :
        !tree.branch ? '分离 HEAD，需先保存分支' :
        changes === null ? '无法确认工作树状态' : changes > 0 ? '有未提交改动' : undefined
      return { ...tree, main, available, changes, removalBlock }
    })
    return {
      trees: rows,
      creation: {
        cwd: join(dirname(project.repoPath), `${basename(project.repoPath)}-worktree`),
        branch: '',
        baseRefs: [...refs.local.map((ref) => `refs/heads/${ref}`), ...refs.remote.map((ref) => `refs/remotes/${ref}`)],
        suggestedBase: refs.current ? `refs/heads/${refs.current}` : '',
        checkedOutBranches: trees.flatMap((tree) => tree.branch ? [tree.branch] : [])
      }
    }
  })
  handle(Channels.gitCreateWorktree, async (id: string, input: ProjectWorktreeCreate) => {
    await git.createProjectWorktree((await registry.require(id)).repoPath, input)
    return null
  })
  handle(Channels.gitOpenWorktree, async (id: string, cwd: string) => {
    const path = await git.requireWorktree((await registry.require(id)).repoPath, cwd)
    const error = await shell.openPath(path)
    if (error) throw new AppError('WORKTREE_OPEN', '无法打开工作树目录', error)
    return null
  })
  handle(Channels.gitRemoveWorktree, async (id: string, cwd: string) => {
    const project = await registry.require(id)
    const { projects } = await registry.current()
    const repoIds = new Set(projects.filter((item) => dirsMatch(item.repoPath, project.repoPath)).map((item) => item.id))
    if (runner.list().some((run) => repoIds.has(run.projectId) && run.status === 'running') ||
      release.list().some((job) => repoIds.has(job.projectId) && job.status === 'running')) {
      throw new AppError('WORKTREE_IN_USE', '请先停止项目正在运行的脚本或发版任务')
    }
    await git.removeProjectWorktree(project.repoPath, cwd, protectedWorktreePaths(projects))
    const repos = Object.fromEntries(Object.entries(prefs.get().repos)
      .filter(([, value]) => value.worktreePath && dirsMatch(value.worktreePath, cwd))
      .map(([projectId]) => [projectId, { worktreePath: '' }]))
    if (Object.keys(repos).length) prefs.update({ repos })
    return null
  })
  handle(Channels.gitBranches, async (id: string) => git.branches(await repoPath(id)))
  handle(Channels.gitCheckout, async (id: string, branch: string) => {
    await git.checkout(await repoPath(id), branch)
    return null
  })
  handle(Channels.gitCreateBranch, async (id: string, branch: string, startPoint: string) => {
    await git.createBranch(await repoPath(id), branch, startPoint)
    return null
  })
  handle(Channels.gitMerge, async (id: string, source: string, target: string) => {
    await git.merge(await repoPath(id), source, target)
    return null
  })

  handle(Channels.runnerScripts, async (id: string) => readScripts(await repoPath(id)))
  handle(Channels.runnerStart, async (id: string, script: string) =>
    runner.start({ projectId: id, repoPath: await repoPath(id), script })
  )
  handle(Channels.runnerStop, async (runId: string) => {
    await runner.stop(runId)
    return null
  })
  handle(Channels.runnerList, () => runner.list())
  handle(Channels.runnerBuffer, (runId: string) => runner.buffer(runId))
  handle(Channels.runnerDispose, (runId: string) => {
    runner.dispose(runId)
    return null
  })

  handle(Channels.launcherOpen, async (id: string, opener: OpenerKind) => {
    const project = await registry.require(id)
    if (opener === 'wechat' && project.type !== 'miniapp') {
      throw new AppError('NOT_MINIAPP', '只有小程序项目可以用微信开发者工具打开')
    }
    const { terminal, wechatDevtoolsCli, repos } = prefs.get()
    const active = await repoPath(id)
    await launcher.open(opener, {
      repoPath: active,
      terminal,
      wechatDevtoolsCli,
      miniprogramRoot: repos[id]?.miniprogramRoot,
      pathBases: await checkoutBases(project.repoPath)
    })
    return null
  })

  const requireMiniapp = async (id: string) => {
    const project = await registry.require(id)
    if (project.type !== 'miniapp') throw new AppError('NOT_MINIAPP', '只有小程序项目可以发版')
    const override = prefs.get().repos[id]?.miniprogramRoot?.trim()
    const path = await repoPath(id)
    const root = override ? resolveMiniprogramRoot(path, override, await checkoutBases(project.repoPath)) : await findMiniprogramRoot(path)
    return { project, root, path }
  }

  handle(Channels.releaseInfo, async (id: string) => {
    const { root, path } = await requireMiniapp(id)
    const status = await git.status(path).catch(() => null)
    return buildReleaseInfo({ repoPath: path, root, repoPrefs: prefs.get().repos[id] ?? {}, status })
  })
  handle(Channels.releaseStart, async (req: ReleaseRequest) => {
    const { root, path } = await requireMiniapp(req.projectId)
    const { wechatDevtoolsCli, wechatDevtoolsToken } = prefs.get()
    return release.start(req, { repoPath: path, root, cli: wechatDevtoolsCli, token: wechatDevtoolsToken })
  })
  handle(Channels.releaseCancel, async (jobId: string) => {
    await release.cancel(jobId)
    return null
  })
  handle(Channels.releaseList, () => release.list())

  handle(Channels.tapdStatus, () => tapdToken.status())
  handle(Channels.tapdSetToken, (token: string | null) => {
    tapdToken.set(token)
    tapd.reset()
    report.reset()
    return tapdToken.status()
  })
  handle(Channels.tapdBoard, (force?: boolean) => poller.refresh({ force: Boolean(force) }))
  handle(Channels.tapdImage, async (url: string, workspaceId: string) => {
    const token = tapdToken.get()
    if (!token) throw new AppError('TAPD_TOKEN_MISSING', '请先在「设置」中配置 TAPD 令牌')
    return loadTapdImage({ pageUrl: url, workspaceId, token })
  })
  handle(Channels.tapdDetail, async (key: string): Promise<TapdDetail> => {
    const detail = await tapd.detail(key)
    const card = await findCard(prefs.get().vaultPath, detail.item.id)
    return { ...detail, card }
  })
  const transitionOne = async (key: string, to: string, comment?: string): Promise<TapdTransitionResult> => {
    let commentError: TapdTransitionResult['commentError'] = null
    try {
      await tapd.transition(key, to, comment)
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'TAPD_COMMENT_FAILED') throw error
      commentError = toErrorInfo(error)
    }
    const close = (await tapd.closingStatus(key)) ? await closeLocalIssue(() => multica.closeByTapd(key)) : { identifier: null, warning: null }
    return { ...close, commentError }
  }
  handle(Channels.tapdTransition, (key: string, to: string, comment?: string) => transitionOne(key, to, comment))
  handle(Channels.tapdTransitionOptions, (keys: string[]) => tapd.transitionOptions(keys))
  handle(Channels.tapdTransitionBatch, async (keys: string[], label: string, comment?: string): Promise<TapdBatchResult> => {
    const choice = (await tapd.transitionOptions(keys)).find((item) => item.label === label)
    if (!choice || choice.targets.length === 0) throw new AppError('TAPD_TRANSITION_NOT_ALLOWED', '这些单都不能改成这个状态')
    const succeeded: TapdBatchResult['succeeded'] = []
    const failed: TapdBatchResult['failed'] = []
    for (const target of choice.targets) {
      try {
        succeeded.push({ key: target.key, result: await transitionOne(target.key, target.to, comment) })
      } catch (error) {
        failed.push({ key: target.key, message: toErrorInfo(error).message })
      }
    }
    return { label, succeeded, failed }
  })
  handle(Channels.tapdCreateCard, async (key: string, projectId: string) => {
    const project = await registry.require(projectId)
    const { item, description } = await tapd.detail(key)
    return createCard({ vaultPath: prefs.get().vaultPath, project, item, description })
  })
  handle(Channels.tapdOpenCard, async (relPath: string) => {
    const vaultPath = prefs.get().vaultPath
    const full = resolve(vaultPath, relPath)
    if (!full.startsWith(resolve(vaultPath) + sep) || !existsSync(full)) {
      throw new AppError('CARD_NOT_FOUND', `vault 中没有这个文件：${relPath}`)
    }
    await shell.openExternal(
      `obsidian://open?vault=${encodeURIComponent(basename(vaultPath))}&file=${encodeURIComponent(relPath)}`
    )
    return null
  })
  handle(Channels.tapdTerminalBinding, (key: string) => terminalTargets.binding(key))
  handle(Channels.tapdTerminalTargets, async (projectId: string, key?: string) => {
    const project = await registry.require(projectId)
    const repoPrefs = prefs.get().repos[project.id]
    return terminalTargets.options(project, repoPrefs?.worktreePath, repoPrefs?.terminalExecutionMode ?? 'in_place', key)
  })
  handle(Channels.tapdTerminalGitView, async (key: string) => {
    const binding = terminalTargets.binding(key)
    if (!binding) throw new AppError('TERMINAL_UNBOUND', '此任务还没有执行目录')
    await terminalTargets.verify(await registry.require(binding.projectId), binding)
    const next = prefs.update({
      repos: { [binding.projectId]: { worktreePath: dirsMatch(binding.repoPath, binding.cwd) ? '' : binding.cwd } }
    })
    return { projectId: binding.projectId, prefs: publicPrefs(next) }
  })
  const launchTerminalTask = async (req: TerminalDispatchRequest): Promise<TerminalDispatchResult> => {
    const existing = terminalSessions.find(req.tapdKey, shells.list())
    if (existing && req.target.mode !== 'bound') {
      throw new AppError('TERMINAL_TASK_RUNNING', '此任务已有打开的终端。如需更换目录，请先关闭原终端')
    }
    const project = await registry.require(req.projectId)
    const title = req.title.trim()
    if (!title) throw new AppError('INVALID_TITLE', '任务标题不能为空')
    const prepare = () => terminalTargets.prepare(project, req.target, prefs.get().repos[project.id]?.worktreePath, req.tapdKey)
    if (existing) {
      await prepare()
      return { session: existing, reused: true, card: null }
    }

    const vaultPath = requireVaultPath()
    // Validate an existing directory before doing remote/context work; create only after loading the TAPD task.
    const prepared = req.target.mode === 'create' ? null : await prepare()

    let tapdItem = undefined
    let finalDesc = req.description ?? ''
    let designs: { name: string; url: string }[] = []
    let contracts: { title: string; path: string; body: string }[] = []

    if (req.tapdKey) {
      const detail = await tapd.detail(req.tapdKey)
      tapdItem = detail.item
      if (!finalDesc.trim()) finalDesc = detail.description
      const aligned = await align.forDispatch(req.tapdKey, req.align)
      designs = aligned.designs
      contracts = aligned.contracts
    }

    const target = prepared ?? await prepare()
    const uaLoc = resolveProjectUaLocation(vaultPath, project)
    const uaContext = uaLoc.graphDir
      ? buildUaDispatchContext(target.cwd, `${title}\n${finalDesc}`, 6, {
          graphDir: uaLoc.graphDir,
          graphRel: uaLoc.graphRel
        })
      : null
    let knowledgeContext: string | null = null
    const knowledgeQuery = knowledgeDispatchQuery(title, finalDesc)
    if (knowledgeQuery) {
      try {
        const hits = await knowledge.search(knowledgeQuery, projectLabel(project.obsidianLink) || project.name)
        knowledgeContext = renderKnowledgeDispatchContext(hits)
      } catch {
        knowledgeContext = null
      }
    }

    const { cardRel, cardFullPath } = await upsertVaultTerminalTaskCard({
      vaultPath,
      project,
      writer: req.writer,
      title,
      description: finalDesc,
      tapdItem,
      designs,
      contracts,
      uaContext,
      knowledgeContext,
      recordDispatch: false
    })

    const shellLine = buildTerminalAiLaunchLine({
      writer: req.writer,
      cardFullPath,
      title,
      shell: process.platform === 'win32' ? 'powershell' : 'posix'
    })
    await terminalTargets.verify(await registry.require(req.projectId), target)
    // Keep the validated binding even if opening or writing to the terminal fails.
    if (req.tapdKey && req.target.mode !== 'bound' && req.target.mode !== 'create') terminalTargets.save(req.tapdKey, target)
    if ((req.target.mode === 'worktree' || req.target.mode === 'in_place') && req.target.saveDefault) {
      prefs.update({ repos: { [project.id]: { terminalExecutionMode: req.target.mode } } })
    }
    const session = await shells.open(project.id, 120, 28, 'powershell', {
      cwd: target.cwd,
      title: `${project.name} · ${title.slice(0, 40)}`
    })
    try {
      shells.write(session.id, `${shellLine}\r`)
    } catch (error) {
      shells.close(session.id)
      throw error
    }
    const revision = target.branch ?? (target.detachedHead ? `HEAD ${target.detachedHead}` : null)
    const warning = await recordTerminalDispatch(cardFullPath, req.writer, revision)
      .then(() => undefined, () => '终端已启动，但任务卡的执行记录未能写入。')
    return { session: shells.list().find((item) => item.id === session.id) ?? session, reused: false, card: cardRel, warning }
  }
  handle(Channels.tapdDispatchTerminal, (req: TerminalDispatchRequest) =>
    terminalSessions.run(req.tapdKey, () => launchTerminalTask(req))
  )

  handle(Channels.apifoxStatus, () => apifoxToken.status())
  handle(Channels.apifoxSetToken, (token: string | null) => apifoxToken.set(token))
  const cnb = new CnbController(services)
  const uaViewer = new UaViewerHost()
  handle(Channels.cnbStatus, () => cnbToken.status())
  handle(Channels.cnbSetToken, (token: string | null) => cnbToken.set(token))
  handle(Channels.cnbList, (projectId: string) => cnb.list(projectId))
  handle(Channels.cnbSummary, () => cnb.summary())
  handle(Channels.cnbTriggers, (projectId: string, branch: string) => cnb.triggers(projectId, branch))
  handle(Channels.cnbStart, (projectId: string, branch: string, event: string) => cnb.start(projectId, branch, event))
  const requireVaultPath = () => {
    const vaultPath = prefs.get().vaultPath
    if (!vaultPath || !existsSync(vaultPath)) throw new AppError('VAULT_MISSING', '请先在设置中配置有效的 vault 路径')
    return vaultPath
  }
  handle(Channels.uaGraphStatus, async (projectId: string) => {
    const project = await registry.require(projectId)
    const vaultPath = prefs.get().vaultPath
    const loc = resolveProjectUaLocation(vaultPath, project)
    if (loc.graphDir && vaultPath && existsSync(join(loc.graphDir, 'domain-graph.json'))) {
      try {
        exportDomainInteractionToVault({ vaultPath, project, graphDir: loc.graphDir, today: todayStamp() })
      } catch {
        // ignore
      }
    }
    return {
      hasGraph: loc.hasGraph,
      location: loc.location,
      dataDir: loc.dataDir,
      graphRel: loc.graphRel,
      hasRepoResidue: loc.hasRepoResidue,
      summary: loc.graphDir ? readUaGraphSummaryFromDir(loc.graphDir) : null,
      viewerUrl: uaViewer.runningUrl(projectId),
      plugin: detectUaClaudePlugin()
    }
  })
  handle(Channels.uaOpenDashboard, async (projectId: string) => {
    const project = await registry.require(projectId)
    const loc = resolveProjectUaLocation(prefs.get().vaultPath, project)
    const url = await uaViewer.open(projectId, { graphDir: loc.graphDir, repoPath: project.repoPath })
    await shell.openExternal(url)
    return { url }
  })
  handle(Channels.uaStopDashboard, async (projectId: string) => {
    await uaViewer.stop(projectId)
    return null
  })
  handle(Channels.uaPrepareTerminal, async (projectId: string, mode?: 'code' | 'domain') => {
    const vaultPath = requireVaultPath()
    const project = await registry.require(projectId)
    const target = projectVaultUaDir(vaultPath, project)
    if (!target) throw new AppError('VAULT_MISSING', '无法解析项目在 Vault 中的目录')
    stageVaultUaToRepo(target.dir, project.repoPath)
    const plugin = detectUaClaudePlugin()
    const helperPath = ensureUaSyncHelper()
    const claudeCmd = mode === 'domain' ? plugin.claudeDomainCmd : plugin.claudeUnderstandCmd
    const shellLine = buildUaTerminalLine({
      claudeCmd,
      helperPath,
      repoPath: project.repoPath,
      vaultUaDir: target.dir
    })
    return { shellLine, vaultRel: target.rel }
  })
  handle(Channels.uaSyncToVault, async (projectId: string) => {
    const vaultPath = requireVaultPath()
    const project = await registry.require(projectId)
    const target = projectVaultUaDir(vaultPath, project)
    if (!target) throw new AppError('VAULT_MISSING', '无法解析项目在 Vault 中的目录')
    const { movedFiles, cleanedRepo } = syncRepoUaToVault(project.repoPath, target.dir)
    if (existsSync(join(target.dir, 'domain-graph.json'))) {
      try {
        exportDomainInteractionToVault({ vaultPath, project, graphDir: target.dir, today: todayStamp() })
      } catch {
        // ignore doc export error during sync
      }
    }
    return { vaultRel: target.rel, movedFiles, cleanedRepo }
  })
  handle(Channels.uaExportDomainDoc, async (projectId: string) => {
    const vaultPath = requireVaultPath()
    const project = await registry.require(projectId)
    const loc = resolveProjectUaLocation(vaultPath, project)
    if (!loc.graphDir) {
      throw new AppError(
        'UA_DOMAIN_MISSING',
        '还没有生成业务域图谱。请先点「生成业务流程图」在终端运行 /understand-domain。'
      )
    }
    const res = exportDomainInteractionToVault({
      vaultPath,
      project,
      graphDir: loc.graphDir,
      today: todayStamp()
    })
    await shell.openPath(res.htmlFullPath)
    shell.showItemInFolder(res.htmlFullPath)
    return res.htmlRel
  })
  handle(Channels.uaDiffImpact, async (projectId: string, paths: string[]) => {
    const project = await registry.require(projectId)
    const loc = resolveProjectUaLocation(prefs.get().vaultPath, project)
    return analyzeUaDiffImpact(project.repoPath, Array.isArray(paths) ? paths : [], 12, {
      graphDir: loc.graphDir,
      graphRel: loc.graphRel
    })
  })
  handle(Channels.uaVaultStatus, () => {
    const plugin = detectUaClaudePlugin()
    const vaultPath = prefs.get().vaultPath
    if (!vaultPath || !existsSync(vaultPath)) {
      return {
        hasGraph: false,
        location: null,
        dataDir: null,
        graphRel: null,
        hasRepoResidue: false,
        summary: null,
        viewerUrl: null,
        plugin
      }
    }
    const graph = findUaGraph(vaultPath)
    return {
      hasGraph: Boolean(graph),
      location: graph ? ('vault' as const) : null,
      dataDir: graph?.dataDir ?? null,
      graphRel: graph?.graphRel ?? null,
      hasRepoResidue: false,
      summary: graph ? readUaGraphSummary(vaultPath, graph.dataDir) : null,
      viewerUrl: uaViewer.runningUrl('__vault__'),
      plugin
    }
  })
  handle(Channels.uaOpenVaultDashboard, async () => {
    const vaultPath = requireVaultPath()
    const graph = findUaGraph(vaultPath)
    const url = await uaViewer.open('__vault__', {
      graphDir: graph ? join(vaultPath, graph.dataDir) : null,
      repoPath: vaultPath,
      missingHint: '知识库还没有 UA 图谱。可在知识页点「在终端生成知识图谱」执行 /understand-knowledge .'
    })
    await shell.openExternal(url)
    return { url }
  })
  handle(Channels.uaStopVaultDashboard, async () => {
    await uaViewer.stop('__vault__')
    return null
  })
  handle(Channels.alignList, (key: string) => align.state(key))
  handle(Channels.alignAdd, (key: string, url: string) => align.add(key, url))
  handle(Channels.alignRefresh, (key: string, url: string) => align.refresh(key, url))
  handle(Channels.alignRemove, (key: string, urlOrTarget: string) => align.remove(key, urlOrTarget))
  handle(Channels.alignRename, (key: string, url: string, name: string) => align.rename(key, url, name))
  handle(Channels.alignMcpSnippet, (projectId: string) => mcpSnippet(projectId))

  const commitWriterRunner = new ReportWriterRunner({
    spawn: (command, args, cwd) => spawn(command, args, { cwd, windowsHide: true, stdio: 'pipe' }),
    kill: killTree,
    timeoutMs: 90_000,
    busyMessage: '正在生成提交信息，请稍候'
  })
  const writerFs = {
    exists: existsSync,
    list: (d: string) => {
      try {
        return readdirSync(d)
      } catch {
        return []
      }
    }
  }

  handle(Channels.gitChanges, async (id: string) => git.changes(await repoPath(id)))
  handle(Channels.gitDiff, async (id: string, path: string) => git.diff(await repoPath(id), path))
  handle(Channels.gitCommit, async (id: string, files: string[], message: string) =>
    git.commitFiles(await repoPath(id), files, message)
  )
  handle(Channels.gitDiscard, async (id: string, files: string[]) => {
    await git.discardFiles(await repoPath(id), Array.isArray(files) ? files : [])
    return null
  })
  handle(Channels.gitGenerateCommitMsg, async (id: string, files: string[], writer?: ReportWriter) => {
    const path = await repoPath(id)
    const material = await git.commitMaterial(path, Array.isArray(files) ? files : [])
    const prompt = buildCommitPrompt(material)
    const reportPrefs = prefs.get().report ?? {}
    const chosenWriter: ReportWriter =
      writer === 'claude' || writer === 'cursor' || writer === 'codex' ? writer : 'claude'
    const dir = await mkdtemp(join(tmpdir(), 'wb-commit-'))
    try {
      const cmd = resolveWriter(
        {
          writer: chosenWriter,
          claudePath: reportPrefs.claudePath,
          cursorAgentPath: reportPrefs.cursorAgentPath,
          codexPath: reportPrefs.codexPath,
          workspace: chosenWriter === 'cursor' ? path : dir,
          profile: 'fast'
        },
        process.env,
        writerFs
      )
      const out = await commitWriterRunner.run(cmd, prompt, chosenWriter === 'cursor' ? path : dir, () => undefined)
      return cleanCommitMessage(out)
    } finally {
      void rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined)
    }
  })
  handle(Channels.gitStashes, async (id: string) => git.stashes(await repoPath(id)))
  handle(Channels.gitStashPush, async (id: string, message?: string) => {
    await git.stashPush(await repoPath(id), message)
    return null
  })
  handle(Channels.gitStashPop, async (id: string, index: number) => {
    await git.stashPop(await repoPath(id), index)
    return null
  })
  handle(Channels.gitStashDrop, async (id: string, index: number) => {
    await git.stashDrop(await repoPath(id), index)
    return null
  })
  handle(Channels.gitRemoteWeb, async (id: string) => {
    const remote = await git.origin(await repoPath(id))
    return remote ? remoteWebUrl(remote) : null
  })
  handle(Channels.gitHistory, async (id: string, query: HistoryQuery) => git.history(await repoPath(id), query))
  handle(Channels.gitHistoryRefs, async (id: string) => git.historyRefs(await repoPath(id)))
  handle(Channels.gitCommitFiles, async (id: string, rev: string) => git.listCommitFiles(await repoPath(id), rev))
  handle(Channels.gitFileDiff, async (id: string, rev: string, file: string) =>
    git.showFileDiff(await repoPath(id), rev, file)
  )

  const parseTapdKey = (key: string | null): { id: string; kind: TapdKind } | null => {
    const m = key ? /^(story|bug|task):(\d+)$/.exec(key) : null
    return m ? { kind: m[1] as TapdKind, id: m[2] } : null
  }
  const issueRepo = async (repoId: string | null) => (repoId ? registry.require(repoId) : null)
  const backfill = async (detail: Omit<MulticaIssueDetail, 'card'>, project: Project) => {
    let evidence: string | undefined
    try {
      const status = await git.status(await repoPath(project.id))
      let build: string | null = null
      try {
        const listed = await cnb.list(project.id)
        const latest = listed.builds[0]
        if (latest) build = `${latest.status} ${latest.title}`.trim()
      } catch {
        build = null
      }
      evidence = backfillEvidence({ branch: status.branch, changes: status.changes, build })
    } catch {
      evidence = undefined
    }
    return backfillCard({
      vaultPath: prefs.get().vaultPath,
      project,
      issue: detail.issue,
      description: detail.description,
      conclusion: detail.conclusion,
      tapd: parseTapdKey(detail.issue.tapdKey),
      evidence
    })
  }

  handle(Channels.multicaOverview, async (force?: boolean) => {
    await registry.current().catch(() => null)
    return multica.overview(Boolean(force))
  })
  handle(Channels.multicaIssue, async (id: string, pageUrl?: string): Promise<MulticaIssueDetail> => {
    await registry.current().catch(() => null)
    const detail = await multica.issue(id, pageUrl)
    const vaultPath = prefs.get().vaultPath
    const tapdRef = parseTapdKey(detail.issue.tapdKey)
    const card = (await findCardBy(vaultPath, 'multica_id', detail.issue.identifier)) ?? (tapdRef ? await findCard(vaultPath, tapdRef.id) : null)
    return { ...detail, card }
  })
  handle(Channels.multicaFindByTapd, (tapdKey: string) => multica.findByTapd(tapdKey))
  const pendingMulticaDispatch = new Set<string>()
  const dispatchToMultica = async (req: MulticaDispatchRequest) => {
    await registry.current().catch(() => null)
    const { item, description } = await tapd.detail(req.tapdKey)
    const finalDesc = req.description !== undefined ? req.description : description
    const tapdPrefs = prefs.get().tapd
    const tapdRepoId = item.iterationId ? tapdPrefs?.iterationRepos?.[item.iterationId] : tapdPrefs?.itemRepos?.[item.key]
    const mappedRepoId = req.issueId
      ? req.worktree && await multica.localIssueRepo(req.issueId)
      : req.projectId ? (await multica.project(req.projectId))?.repoId : null
    const repoId = mappedRepoId ?? tapdRepoId
    const repo = repoId ? registry.cachedProjects().find((p) => p.id === repoId) : undefined
    const workingPath = repo?.available ? await repoPath(repo.id) : null
    const branch = workingPath ? await git.status(workingPath).then((item) => item.branch).catch(() => null) : null
    const aligned = await align.forDispatch(req.tapdKey, req.align)
    if (req.worktree && (!mappedRepoId || !repo?.available || (req.issueId && req.worktree.mode !== 'worktree'))) {
      throw new AppError('MULTICA_WORKTREE_REPO', '请选择关联了可用本地仓库的 Multica 项目或任务')
    }
    let worktreeNote
    if (req.worktree?.mode === 'worktree' && repo) {
      // Selecting an existing worktree adds a verified note only; do not create or change a binding.
      worktreeNote = await terminalTargets.prepare(repo, req.worktree, null)
    } else if (req.worktree && repo) {
      const existing = await multica.findByTapd(req.tapdKey)
      if (existing) throw new AppError('MULTICA_ALREADY_DISPATCHED', `已经派过单：${existing.identifier}`)
      const key = multicaWorktreeKey(req.tapdKey)
      const prepared = terminalTargets.binding(key)
      if (prepared && req.worktree.mode === 'create' &&
        (!dirsMatch(prepared.cwd, req.worktree.cwd) || prepared.branch !== req.worktree.branch.trim())) {
        throw new AppError('MULTICA_WORKTREE_EXISTS', '已为此任务准备工作树，请刷新后复用')
      }
      worktreeNote = await terminalTargets.prepare(repo, prepared ? { mode: 'bound' } : req.worktree, null, key)
    }
    let body = appendAlign(
      dispatchDescription({ repoPath: workingPath, branch, branchNote: req.branchNote, worktreeNote, kind: item.kind, url: item.url, body: finalDesc }),
      aligned.designs,
      aligned.contracts
    )
    const uaLoc = repo ? resolveProjectUaLocation(prefs.get().vaultPath, repo) : null
    const uaContext =
      repo && uaLoc?.graphDir
        ? buildUaDispatchContext(repo.repoPath, `${req.title}\n${finalDesc}`, 6, {
            graphDir: uaLoc.graphDir,
            graphRel: uaLoc.graphRel
          })
        : null
    if (uaContext) body = `${body.trim()}\n\n${uaContext}\n`
    const result = await multica.dispatch(req, body)
    if (req.agentId) prefs.update({ multica: { lastAgentId: req.agentId } })
    return result
  }
  handle(Channels.multicaDispatch, async (req: MulticaDispatchRequest) => {
    if (pendingMulticaDispatch.has(req.tapdKey)) throw new AppError('MULTICA_DISPATCH_PENDING', '此任务正在派单，请稍等')
    pendingMulticaDispatch.add(req.tapdKey)
    try {
      return await dispatchToMultica(req)
    } finally {
      pendingMulticaDispatch.delete(req.tapdKey)
    }
  })
  handle(Channels.multicaComment, async (id: string, text: string, pageUrl?: string) => {
    if (!text.trim()) throw new AppError('INVALID_COMMENT', '评论不能为空')
    await multica.comment(id, text, pageUrl)
    return null
  })
  handle(Channels.multicaComplete, async (id: string, commit: MulticaCommitRequest | null, pageUrl?: string): Promise<MulticaCompleteResult> => {
    await registry.current().catch(() => null)
    const detail = await multica.issue(id, pageUrl)
    const project = await issueRepo(detail.issue.repoId)
    let hash: string | null = null
    if (commit) {
      if (!project) throw new AppError('MULTICA_NO_REPO', '任务没有对应仓库，无法提交')
      hash = await git.commitFiles(await repoPath(project.id), commit.files, commit.message)
    }
    await multica.complete(id, pageUrl)
    if (!project) return { card: null, commit: hash, warning: '任务没有对应仓库，未回填任务卡' }
    try {
      return { card: await backfill(detail, project), commit: hash }
    } catch (e) {
      return { card: null, commit: hash, warning: `已标为完成，但回填任务卡失败：${e instanceof Error ? e.message : String(e)}` }
    }
  })
  handle(Channels.multicaBackfill, async (id: string, pageUrl?: string) => {
    await registry.current().catch(() => null)
    const detail = await multica.issue(id, pageUrl)
    const project = await issueRepo(detail.issue.repoId)
    if (!project) throw new AppError('MULTICA_NO_REPO', '任务没有对应仓库，请先在设置中映射 multica 项目')
    return backfill(detail, project)
  })
  handle(Channels.multicaWebProjects, async (pageUrl?: string) => {
    await registry.current().catch(() => null)
    return multica.webProjects(pageUrl)
  })
  handle(Channels.multicaWebIssues, async (pageUrl?: string) => {
    await registry.current().catch(() => null)
    return multica.webIssues(pageUrl)
  })
  handle(Channels.multicaLocalCatalog, async () => {
    await registry.current().catch(() => null)
    return multica.localCatalog()
  })
  handle(Channels.multicaSyncProjects, async () => {
    await registry.current().catch(() => null)
    return multica.syncProjects()
  })
  handle(Channels.multicaLaunchDesktop, async () => {
    const exe = desktopExe(process.env)
    if (!existsSync(exe)) throw new AppError('MULTICA_DESKTOP_MISSING', '没有找到 multica 桌面端', exe)
    await new Promise<void>((resolve, reject) => {
      const child = spawn(exe, [], { detached: true, stdio: 'ignore', env: multicaRuntimeEnv(process.env) })
      child.once('error', (error) => reject(new AppError('MULTICA_DESKTOP_FAILED', `启动 multica 桌面端失败：${error.message}`)))
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
    return null
  })

  handle(Channels.reportCollect, (kind: ReportKind, range: ReportRange) => report.collect(kind, range))
  handle(Channels.reportGenerate, (req: ReportGenerateRequest) => report.generate(req))
  handle(Channels.reportCancel, () => {
    report.cancel()
    return null
  })
  handle(Channels.reportSave, (kind: ReportKind, range: ReportRange, content: string) => report.save(kind, range, content))

  handle(Channels.knowledgeAsk, (req: KnowledgeAskRequest) => knowledge.ask(req))
  handle(Channels.knowledgeCancel, () => {
    knowledge.cancel()
    return null
  })
  handle(Channels.knowledgeSearch, (query: string, project?: string) => knowledge.search(query, project))
  handle(Channels.knowledgeDraft, (req: KnowledgeDraftRequest) => knowledge.draft(req))
  handle(Channels.knowledgeSave, (req: KnowledgeSaveRequest) => knowledge.save(req))
  handle(Channels.knowledgeIngest, (paths: string[]) => knowledge.ingest(paths))
  handle(Channels.knowledgeIngestClipboard, () => knowledge.ingestClipboard())

  const assistant = new AssistantController(
    services,
    knowledge,
    (text) => send(Events.assistantProgress, text),
    new AssistantThreadStore(join(app.getPath('userData'), 'assistant-threads.json'))
  )
  handle(Channels.assistantSend, (text: string, context: AssistantContext) => assistant.send(text, context))
  handle(Channels.assistantConfirm, () => assistant.confirm())
  handle(Channels.assistantCancel, () => assistant.cancel())
  handle(Channels.assistantSession, () => assistant.session())
  handle(Channels.assistantOpenThread, (id: string | null) => assistant.openThread(id))
  handle(Channels.assistantRemoveThread, (id: string) => assistant.removeThread(id))

  handle(Channels.projectAdd, async (req: ProjectWriteRequest) => {
    const project = await projects.add(req)
    send(Events.registryChanged)
    return project
  })
  handle(Channels.projectUpdate, async (id: string, req: ProjectWriteRequest) => {
    const project = await projects.update(id, req)
    send(Events.registryChanged)
    return project
  })
  handle(Channels.projectRemove, async (id: string) => {
    await projects.remove(id)
    send(Events.registryChanged)
    return null
  })
  handle(Channels.projectDetectType, (dir: string): Promise<ProjectType> => detectType(dir))
  handle(Channels.projectLookup, async (id: string): Promise<LookupResult> => {
    const project = (await registry.current()).projects.find((item) => item.id === id)
    if (!project) throw new AppError('PROJECT_NOT_FOUND', '找不到这个项目')
    if (!project.available) throw new AppError('PROJECT_UNAVAILABLE', project.unavailableReason || '项目不可用')
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    return writeProjectLookup({ vaultPath: prefs.get().vaultPath, projectName: project.name, obsidianLink: project.obsidianLink, repoPath: project.repoPath, today })
  })
  handle(Channels.projectClone, (req: CloneRequest) => clones.clone(req.url, req.dest, (progress) => send(Events.projectCloneProgress, progress)))
  handle(Channels.projectCancelClone, () => {
    void clones.cancel()
    return null
  })

  // 加密后的令牌只在主进程使用
  handle(Channels.settingsGet, () => publicPrefs(prefs.get()))
  handle(Channels.settingsSet, async (patch: PrefsPatch) => {
    const prev = prefs.get()
    const { tapdTokenEnc: _tapd, apifoxTokenEnc: _apifox, cnbTokenEnc: _cnb, ...safePatch } = patch
    if (safePatch.hotkey && safePatch.hotkey !== prev.hotkey) hotkey.apply('window', safePatch.hotkey)
    if (safePatch.globalCommandHotkey !== undefined && safePatch.globalCommandHotkey !== (prev.globalCommandHotkey ?? DEFAULT_GLOBAL_COMMAND_HOTKEY)) {
      hotkey.apply('commandSearch', safePatch.globalCommandHotkey)
    }
    if (safePatch.vaultSearchHotkey !== undefined && safePatch.vaultSearchHotkey !== (prev.vaultSearchHotkey ?? '')) {
      hotkey.apply('vaultSearch', safePatch.vaultSearchHotkey)
    }
    if (safePatch.todoHotkey !== undefined && safePatch.todoHotkey !== (prev.todoHotkey ?? '')) {
      hotkey.apply('todo', safePatch.todoHotkey)
    }
    if (safePatch.assistantHotkey !== undefined && safePatch.assistantHotkey !== (prev.assistantHotkey ?? '')) {
      hotkey.apply('assistant', safePatch.assistantHotkey)
    }
    if (safePatch.autoLaunch !== undefined && safePatch.autoLaunch !== prev.autoLaunch) {
      try {
        app.setLoginItemSettings({ openAtLogin: Boolean(safePatch.autoLaunch), args: ['--hidden'] })
      } catch {
        // 开发态或无权限时忽略
      }
    }
    if (prev.knowledge?.ocr === true && safePatch.knowledge?.ocr === false) stopOcrService()
    const next = prefs.update(safePatch)
    if (safePatch.multica && ('profile' in safePatch.multica || 'cliPath' in safePatch.multica)) multica.reset()
    if (safePatch.report && ('authors' in safePatch.report || 'displayName' in safePatch.report)) report.reset()
    if (next.vaultPath !== prev.vaultPath) {
      registry.watch()
      await registry.load().catch(() => undefined)
      send(Events.registryChanged)
    }
    return publicPrefs(next)
  })
  handle(Channels.settingsRestoreFromVault, () => {
    const vaultPath = prefs.get().vaultPath
    if (!vaultPath || !existsSync(vaultPath)) throw new AppError('VAULT_MISSING', '请先配置有效的 vault 路径')
    const backup = readVaultPrefsBackup(vaultPath)
    if (!backup) throw new AppError('PREFS_BACKUP_MISSING', `Vault 中还没有偏好备份（${VAULT_PREFS_REL}）`)
    if (backup.hotkey && backup.hotkey !== prefs.get().hotkey) {
      try {
        hotkey.apply('window', backup.hotkey)
      } catch {
        // ignore hotkey conflict on restore
      }
    }
    if (backup.vaultSearchHotkey !== undefined && backup.vaultSearchHotkey !== (prefs.get().vaultSearchHotkey ?? '')) {
      try {
        hotkey.apply('vaultSearch', backup.vaultSearchHotkey)
      } catch {
        // ignore hotkey conflict on restore
      }
    }
    if (backup.todoHotkey !== undefined && backup.todoHotkey !== (prefs.get().todoHotkey ?? '')) {
      try {
        hotkey.apply('todo', backup.todoHotkey)
      } catch {
        // ignore hotkey conflict on restore
      }
    }
    if (backup.assistantHotkey !== undefined && backup.assistantHotkey !== (prefs.get().assistantHotkey ?? '')) {
      try {
        hotkey.apply('assistant', backup.assistantHotkey)
      } catch {
        // ignore hotkey conflict on restore
      }
    }
    if (backup.globalCommandHotkey !== undefined && backup.globalCommandHotkey !== (prefs.get().globalCommandHotkey ?? DEFAULT_GLOBAL_COMMAND_HOTKEY)) {
      hotkey.apply('commandSearch', backup.globalCommandHotkey)
    }
    const next = prefs.update(backup)
    multica.reset()
    report.reset()
    return publicPrefs(next)
  })

  handle(Channels.vaultInit, async (path: string) => {
    const result = await initVault(path)
    prefs.update({ vaultPath: result.path })
    registry.watch()
    await registry.load().catch(() => undefined)
    send(Events.registryChanged)
    return result
  })

  handle(Channels.appPickFolder, async (defaultPath?: string) => {
    const r = await dialog.showOpenDialog({ title: '选择 vault 文件夹', defaultPath: defaultPath || undefined, properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })

  handle(Channels.multicaViewShow, (url: string) => {
    multicaPanel.show(url)
    return null
  })
  handle(Channels.multicaViewBounds, (rect: ViewBounds) => {
    multicaPanel.bounds(rect)
    return null
  })
  handle(Channels.multicaViewHide, () => {
    multicaPanel.hide()
    return null
  })
  handle(Channels.multicaViewCover, (covered: boolean) => {
    multicaPanel.cover(Boolean(covered))
    return null
  })
  handle(Channels.apifoxViewShow, (url: string) => {
    apifoxPanel.show(url)
    return null
  })
  handle(Channels.apifoxViewBounds, (rect: ViewBounds) => {
    apifoxPanel.bounds(rect)
    return null
  })
  handle(Channels.apifoxViewHide, () => {
    apifoxPanel.hide()
    return null
  })
  handle(Channels.apifoxViewCover, (covered: boolean) => {
    apifoxPanel.cover(Boolean(covered))
    return null
  })

  handle(Channels.appHostTools, async () => {
    const configuredWechat = prefs.get().wechatDevtoolsCli
    const wechatCli = configuredWechat && existsSync(configuredWechat) ? configuredWechat : await detectWechatCli()
    const multicaCli = resolveCliPath({ configured: prefs.get().multica?.cliPath, env: process.env })
    const which = async (bin: string) => {
      try {
        const found = await execCommand('where.exe', [bin], { timeoutMs: 5000 })
        return found.code === 0 && Boolean(found.stdout.trim())
      } catch {
        return false
      }
    }
    const [git, node, claude, cursorOnPath, multicaOnPath] = await Promise.all([
      which('git'),
      which('node'),
      which('claude'),
      which('cursor-agent'),
      which('multica')
    ])
    const multicaIsFile = /[\\/]/.test(multicaCli)
    return hostTools({
      git,
      node,
      wechat: Boolean(wechatCli),
      multica: multicaIsFile ? existsSync(multicaCli) : multicaOnPath,
      claude,
      cursor: cursorOnPath || cursorAgentInstalled(process.env, existsSync)
    })
  })

  handle(Channels.appOpenExternal, async (url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new AppError('INVALID_URL', `只允许打开 http(s) 链接：${url}`)
    const panel = multicaPanelUrl(url, prefs.get().multica?.webUrl)
    if (panel) {
      send(Events.multicaOpen, panel)
      return null
    }
    await shell.openExternal(url)
    return null
  })

  const stickyNote = new StickyNoteController(services)
  handle(Channels.stickyNoteRead, () => stickyNote.read())
  handle(Channels.stickyNoteWrite, (text: string) => stickyNote.write(text))

  const todo = new TodoController(services)
  handle(Channels.todoList, () => todo.list())
  handle(Channels.todoAdd, (text: string) => todo.add(text))
  handle(Channels.todoToggle, async (id: string): Promise<TodoToggleResult> => {
    const before = (await todo.list()).find((item) => item.id === id)
    const items = await todo.toggle(id)
    const after = items.find((item) => item.id === id)
    const issueId = after?.issue
    const close =
      before && after && !before.done && after.done && issueId
        ? await closeLocalIssue(() => multica.closeLocal(issueId))
        : { identifier: null, warning: null }
    return { items, close }
  })
  handle(Channels.todoRemove, (id: string) => todo.remove(id))

  const localTasks = new LocalTaskStore(join(app.getPath('userData'), 'local-tasks.json'))
  handle(Channels.localTaskList, () => localTasks.list())
  handle(Channels.localTaskAdd, (input: { title: string; note?: string }) => localTasks.add(input))
  handle(Channels.localTaskUpdate, (input: { id: string; title?: string; note?: string; status?: 'todo' | 'doing' | 'done'; pinned?: boolean }) =>
    localTasks.update(input.id, input)
  )
  handle(Channels.localTaskRemove, (id: string) => localTasks.remove(id))
  handle(Channels.localTaskRestore, (id: string) => localTasks.restore(id))
  handle(
    Channels.localTaskDispatch,
    async (req: { id: string; title: string; description?: string; projectId: string | null; agentId: string | null }) => {
      const items = localTasks.list()
      const item = items.find((task) => task.id === req.id)
      if (!item) throw new AppError('LOCAL_TASK_NOT_FOUND', '没有这条任务')
      if (item.issue) throw new AppError('LOCAL_TASK_ALREADY_DISPATCHED', `已派单 ${item.issue}`)
      const title = req.title.trim() || item.title
      const rawDesc = req.description?.trim() || item.note || item.title
      await registry.current().catch(() => null)
      const catalog = req.projectId ? await multica.localCatalog().catch(() => null) : null
      const mp = catalog?.projects.find((project) => project.id === req.projectId) ?? null
      const repo = mp?.repoId ? registry.cachedProjects().find((p) => p.id === mp.repoId) : undefined
      const uaLoc = repo ? resolveProjectUaLocation(prefs.get().vaultPath, repo) : null
      const uaContext =
        repo && uaLoc?.graphDir
          ? buildUaDispatchContext(repo.repoPath, `${title}\n${rawDesc}`, 6, {
              graphDir: uaLoc.graphDir,
              graphRel: uaLoc.graphRel
            })
          : null
      const description = uaContext
        ? `## 仓库\n\n\`${repo!.repoPath}\`\n\n## 描述\n\n${rawDesc}\n\n${uaContext}\n`
        : repo
          ? `## 仓库\n\n\`${repo.repoPath}\`\n\n## 描述\n\n${rawDesc}\n`
          : rawDesc
      const issue = await multica.createIssue({ title, description, projectId: req.projectId, agentId: req.agentId })
      if (req.agentId) prefs.update({ multica: { lastAgentId: req.agentId } })
      return localTasks.markDispatched(req.id, issue.identifier)
    }
  )
  handle(
    Channels.todoDispatch,
    async (req: { id: string; title: string; description?: string; projectId: string | null; agentId: string | null }) => {
      const items = await todo.list()
      const item = items.find((i) => i.id === req.id)
      if (!item) throw new AppError('TODO_NOT_FOUND', '没有这条待办')
      if (item.issue) throw new AppError('TODO_ALREADY_DISPATCHED', `已派单 ${item.issue}`)
      const title = req.title.trim() || item.text
      const rawDesc = req.description?.trim() || item.text
      await registry.current().catch(() => null)
      const catalog = req.projectId ? await multica.localCatalog().catch(() => null) : null
      const mp = catalog?.projects.find((project) => project.id === req.projectId) ?? null
      const repo = mp?.repoId ? registry.cachedProjects().find((p) => p.id === mp.repoId) : undefined
      const uaLoc = repo ? resolveProjectUaLocation(prefs.get().vaultPath, repo) : null
      const uaContext =
        repo && uaLoc?.graphDir
          ? buildUaDispatchContext(repo.repoPath, `${title}\n${rawDesc}`, 6, {
              graphDir: uaLoc.graphDir,
              graphRel: uaLoc.graphRel
            })
          : null
      const description = uaContext
        ? `## 仓库\n\n\`${repo!.repoPath}\`\n\n## 描述\n\n${rawDesc}\n\n${uaContext}\n`
        : repo
          ? `## 仓库\n\n\`${repo.repoPath}\`\n\n## 描述\n\n${rawDesc}\n`
          : rawDesc
      const issue = await multica.createIssue({ title, description, projectId: req.projectId, agentId: req.agentId })
      if (req.agentId) prefs.update({ multica: { lastAgentId: req.agentId } })
      return todo.markDispatched(req.id, issue.identifier)
    }
  )

  registry.on('changed', () => send(Events.registryChanged))
  runner.on('started', (session) => send(Events.runnerStarted, session))
  runner.on('output', (event) => send(Events.runnerOutput, event))
  runner.on('exit', (event) => send(Events.runnerExit, event))

  handle(
    Channels.shellOpen,
    (projectId: string | null, cols: number, rows: number, kind?: 'powershell' | 'bash' | 'cmd', options?: ShellOpenOptions) =>
      shells.open(projectId, cols, rows, kind, options)
  )
  handle(Channels.shellAiSessions, (tool: AiTool, cwd: string | null) => {
    const dir = cwd?.trim() || homedir()
    if (tool !== 'claude' && tool !== 'codex' && tool !== 'cursor') {
      throw new AppError('AI_TOOL', '没有这个终端 AI')
    }
    return listAiSessions(tool, dir, defaultAiSessionRoots())
  })
  handle(Channels.shellWrite, (id: string, data: string) => {
    shells.write(id, data)
    return null
  })
  handle(Channels.shellResize, (id: string, cols: number, rows: number) => {
    shells.resize(id, cols, rows)
    return null
  })
  handle(Channels.shellClose, (id: string) => {
    shells.close(id)
    return null
  })
  handle(Channels.shellList, () => shells.list())
  handle(Channels.shellBuffer, (id: string) => shells.buffer(id))
  shells.on('output', (event) => send(Events.shellOutput, event))
  shells.on('exit', (event) => send(Events.shellExit, event))
  app.on('will-quit', () => {
    shells.killAll()
    uaViewer.killAll()
  })
  release.on('changed', (job: ReleaseJob) => {
    if (job.action === 'upload' && job.status === 'ok' && job.upload) {
      prefs.update({ repos: { [job.projectId]: { lastUploadVersion: job.upload.version } } })
    }
    send(Events.releaseChanged, job)
  })
}
