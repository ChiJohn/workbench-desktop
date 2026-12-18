import { describe, expect, it } from 'vitest'
import { AppError } from '../result'
import { dispatchDescription, MulticaService, type MulticaCliLike } from './multicaService'

const WS = [
  { id: 'w-other', name: '水星', slug: 'iapetus' },
  { id: 'w1', name: 'jinbi', slug: 'jinbi' }
]
const PROJECTS = [
  { id: 'p1', title: '驴充充后台', description: '代码仓库目录：D:\\job\\code\\lvcc-manage-admin' },
  { id: 'p2', title: '无关项目', description: '' }
]
const AGENTS = [
  { id: 'a1', name: '前端开发', archived_at: null },
  { id: 'a2', name: '旧智能体', archived_at: '2026-01-01' }
]
const RUNTIMES = [
  { id: 'r1', name: 'Cursor (PC)', provider: 'cursor', status: 'online', daemon_id: 'd1' },
  { id: 'r2', name: 'Claude (Mac)', provider: 'claude', status: 'offline', daemon_id: 'd2' }
]
const DAEMON = { status: 'running', daemon_id: 'd1', running_task_count: 1 }
const REPOS = [{ id: 'd:\\job\\code\\lvcc-manage-admin', repoPath: 'D:\\job\\code\\lvcc-manage-admin', obsidianLink: 'Projects/驴充充后台/主页' }]

const issue = (n: number, status: string, extra: Record<string, unknown> = {}) => ({
  id: `i${n}`,
  identifier: `JINB-${n}`,
  title: `任务${n}`,
  status,
  assignee_type: 'agent',
  assignee_id: 'a1',
  project_id: 'p1',
  updated_at: `2026-10-2${n % 10}T00:00:00Z`,
  metadata: {},
  ...extra
})

interface Call {
  args: string[]
  workspaceId?: string
  cwd?: string
  body?: string
  profile?: string
}

function fakeCli(routes: Record<string, (args: string[]) => unknown>) {
  const calls: Call[] = []
  const cli: MulticaCliLike = {
    async json<T>(args: string[], opts: { workspaceId?: string; cwd?: string; profile?: string } = {}) {
      calls.push({ args, ...opts, body: opts.cwd ? lastBody : undefined })
      const key = Object.keys(routes).find((k) => args.join(' ').startsWith(k))
      if (!key) throw new Error(`unexpected call: ${args.join(' ')}`)
      return routes[key](args) as T
    },
    async withTempFile<T>(content: string, fn: (name: string, cwd: string) => Promise<T>) {
      lastBody = content
      return fn('body.md', 'C:\\tmp\\x')
    }
  }
  let lastBody = ''
  return { cli, calls }
}

const baseRoutes = (issues: Record<string, ReturnType<typeof issue>[]> = {}) => ({
  'workspace list': () => WS,
  'project list': () => PROJECTS,
  'agent list': () => AGENTS,
  'runtime list': () => RUNTIMES,
  'daemon status': () => DAEMON,
  'issue list': (args: string[]) => {
    const status = args[args.indexOf('--status') + 1]
    const offset = Number(args[args.indexOf('--offset') + 1])
    const all = issues[status] ?? []
    const page = all.slice(offset, offset + 100)
    return { issues: page, has_more: offset + 100 < all.length, total: all.length }
  }
})

function service(routes: Record<string, (args: string[]) => unknown>, prefs: Record<string, unknown> = {}) {
  const f = fakeCli(routes)
  const s = new MulticaService(f.cli, { repos: () => REPOS, prefs: () => prefs })
  return { s, calls: f.calls }
}

describe('MulticaService.overview', () => {
  it('picks the jinbi workspace by default and summarizes open issues', async () => {
    const { s, calls } = service(
      baseRoutes({ in_review: [issue(1, 'in_review', { metadata: { tapd_key: 'story:9' } })], todo: [issue(2, 'todo', { assignee_type: 'member', assignee_id: 'm1', project_id: null })] })
    )
    const o = await s.overview(false)
    expect(o.workspace).toEqual({ id: 'w1', name: 'jinbi', slug: 'jinbi' })
    expect(o.daemon).toEqual({ running: true, runningTasks: 1 })
    expect(o.runtimes).toEqual([{ id: 'r1', name: 'Cursor (PC)', provider: 'cursor', online: true }])
    expect(o.agents).toEqual([{ id: 'a1', name: '前端开发' }])
    expect(o.projects.find((p) => p.id === 'p1')).toMatchObject({ repoId: 'd:\\job\\code\\lvcc-manage-admin', matchedBy: 'path' })
    expect(o.issues).toEqual([
      {
        id: 'i1',
        identifier: 'JINB-1',
        title: '任务1',
        status: 'in_review',
        assigneeType: 'agent',
        assigneeId: 'a1',
        assigneeName: '前端开发',
        projectId: 'p1',
        projectTitle: '驴充充后台',
        repoId: 'd:\\job\\code\\lvcc-manage-admin',
        updatedAt: '2026-10-21T00:00:00Z',
        url: 'https://multica.ai/jinbi/issues/JINB-1',
        tapdKey: 'story:9'
      },
      expect.objectContaining({ id: 'i2', assigneeName: '成员', projectId: null, projectTitle: null, repoId: null })
    ])
    const statuses = calls.filter((c) => c.args[0] === 'issue').map((c) => c.args[c.args.indexOf('--status') + 1])
    expect(statuses.sort()).toEqual(['backlog', 'blocked', 'in_progress', 'in_review', 'todo'])
    expect(calls.find((c) => c.args[0] === 'issue')?.workspaceId).toBe('w1')
  })

  it('uses the configured workspace and pages through long lists', async () => {
    const many = Array.from({ length: 130 }, (_, i) => issue(i + 1, 'backlog'))
    const { s, calls } = service(baseRoutes({ backlog: many }), { workspaceId: 'w-other' })
    const o = await s.overview(false)
    expect(o.workspace.id).toBe('w-other')
    expect(o.issues).toHaveLength(130)
    expect(calls.filter((c) => c.args.includes('backlog')).map((c) => c.args[c.args.indexOf('--offset') + 1])).toEqual(['0', '100'])
  })

  it('caches metadata until forced and tolerates a daemon status failure', async () => {
    const routes = { ...baseRoutes(), 'daemon status': () => { throw new AppError('MULTICA_ERROR', 'no daemon') } }
    const { s, calls } = service(routes)
    const first = await s.overview(false)
    expect(first.daemon).toBeNull()
    expect(first.runtimes).toEqual([])
    await s.overview(false)
    expect(calls.filter((c) => c.args[0] === 'agent').length).toBe(1)
    await s.overview(true)
    expect(calls.filter((c) => c.args[0] === 'agent').length).toBe(2)
  })
})

describe('MulticaService.issue', () => {
  it('returns description, named comments and the last agent comment as conclusion', async () => {
    const { s } = service({
      ...baseRoutes(),
      'issue get': () => ({ ...issue(3, 'in_review'), description: '## 仓库\r\n\r\n`D:\\x`' }),
      'issue comment list': () => [
        { id: 'c1', author_type: 'member', author_id: 'm1', content: '开工', created_at: '2026-10-22T01:00:00Z' },
        { id: 'c2', author_type: 'agent', author_id: 'a1', content: '第一次交付', created_at: '2026-10-22T02:00:00Z' },
        { id: 'c3', author_type: 'agent', author_id: 'a1', content: '最终结论', created_at: '2026-10-22T03:00:00Z' }
      ]
    })
    const d = await s.issue('JINB-3')
    expect(d.description).toBe('## 仓库\n\n`D:\\x`')
    expect(d.comments.map((c) => `${c.authorName}:${c.content}`)).toEqual(['成员:开工', '前端开发:第一次交付', '前端开发:最终结论'])
    expect(d.conclusion).toBe('最终结论')
    expect(d.issue.identifier).toBe('JINB-3')
  })

  it('reads the issue from the server that is showing the page', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'issue get': () => issue(3, 'in_review'),
      'issue comment list': () => []
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : undefined)
    })
    const detail = await s.issue('JINB-3', 'http://localhost:3000/jinbi/issues/JINB-3')
    expect(detail.issue.repoId).toBe(REPOS[0].id)
    const got = f.calls.find((call) => call.args[0] === 'issue' && call.args[1] === 'get')
    expect(got?.profile).toBe('local')
    expect(got?.workspaceId).toBe('w1')
  })
})

describe('MulticaService dispatch', () => {
  it('builds the description from repo, source and body', () => {
    expect(dispatchDescription({ repoPath: 'D:\\r', kind: 'bug', url: 'https://t/1', body: '正文' })).toBe(
      '## 仓库\n\n`D:\\r`\n\n## 来源\n\nTAPD 缺陷：https://t/1\n\n## 描述\n\n正文\n'
    )
    expect(dispatchDescription({ repoPath: null, kind: 'story', url: 'u', body: '' })).toBe('## 来源\n\nTAPD 需求：u\n\n## 描述\n\n（TAPD 正文为空）\n')
  })

  it('finds an existing issue by tapd key', async () => {
    const { s, calls } = service({ ...baseRoutes(), 'issue list': () => ({ issues: [issue(5, 'todo', { metadata: { tapd_key: 'story:9' } })], has_more: false }) })
    expect((await s.findByTapd('story:9'))?.identifier).toBe('JINB-5')
    expect(calls.at(-1)?.args).toEqual(expect.arrayContaining(['--metadata', 'tapd_key=story:9']))
  })

  it('sends the chosen branch as a note and not as the current checkout branch', () => {
    const body = dispatchDescription({
      repoPath: 'D:\\r', branch: 'main', branchNote: '  release/next  ', kind: 'bug', url: 'u', body: '正文'
    })
    expect(body).toContain('## 分支备注\n\n`release/next`')
    expect(body).toContain('不会更改 Multica 的执行目录或工作树')
    expect(body).not.toContain('`main`')
    expect(dispatchDescription({ repoPath: null, branch: 'main', branchNote: ' ', kind: 'bug', url: 'u', body: '' }))
      .toContain('## 分支\n\n`main`')
  })

  it('distinguishes a locally prepared worktree from the Multica runtime directory', () => {
    const body = dispatchDescription({
      repoPath: 'D:/repo', branch: 'main', branchNote: 'other', kind: 'bug', url: 'u', body: '正文',
      worktreeNote: { cwd: 'D:/task-worktrees/123', branch: 'task/multica-123' }
    })
    expect(body).toContain('`D:/task-worktrees/123`')
    expect(body).toContain('`task/multica-123`')
    expect(body).toContain('不会更改 Multica 的执行目录或工作树')
    expect(body).not.toContain('`other`')
  })

  it('creates the issue with project and agent, then writes tapd_key', async () => {
    const { s, calls } = service({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue create': () => issue(7, 'todo'),
      'issue metadata set': () => ({})
    })
    const r = await s.dispatch({ tapdKey: 'bug:1', title: '标题', projectId: 'p1', agentId: 'a1' }, '描述内容')
    expect(r.issue.identifier).toBe('JINB-7')
    expect(r.warning).toBeUndefined()
    const create = calls.find((c) => c.args[1] === 'create')!
    expect(create.args).toEqual(['issue', 'create', '--title', '标题', '--description-file', 'body.md', '--project', 'p1', '--assignee-id', 'a1'])
    expect(create.cwd).toBe('C:\\tmp\\x')
    expect(create.body).toBe('描述内容')
    expect(calls.at(-1)?.args).toEqual(['issue', 'metadata', 'set', 'i7', '--key', 'tapd_key', '--value', 'bug:1', '--type', 'string'])
  })

  it('omits project and assignee when not chosen', async () => {
    const { s, calls } = service({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue create': () => issue(8, 'backlog', { assignee_type: null, assignee_id: null }),
      'issue metadata set': () => ({})
    })
    await s.dispatch({ tapdKey: 'task:2', title: 't', projectId: null, agentId: null }, 'd')
    expect(calls.find((c) => c.args[1] === 'create')!.args).toEqual(['issue', 'create', '--title', 't', '--description-file', 'body.md'])
  })

  it('refuses to dispatch the same tapd item twice', async () => {
    const { s } = service({ ...baseRoutes(), 'issue list': () => ({ issues: [issue(5, 'todo')], has_more: false }) })
    await expect(s.dispatch({ tapdKey: 'story:9', title: 't', projectId: null, agentId: null }, 'd')).rejects.toMatchObject({
      code: 'MULTICA_ALREADY_DISPATCHED'
    })
  })

  it('dispatches a TAPD item on the local profile, not the cloud fallback', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue create': () => issue(7, 'todo'),
      'issue metadata set': () => ({})
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : 'desktop-api.multica.ai')
    })
    const r = await s.dispatch({ tapdKey: 'bug:1', title: '标题', projectId: 'p1', agentId: 'a1' }, '描述内容')
    expect(r.issue.url).toBe('http://localhost:3000/jinbi/issues/JINB-7')
    const touched = f.calls.filter((call) => call.args[0] === 'workspace' || call.args[0] === 'project' || call.args[0] === 'agent' || call.args[0] === 'issue')
    expect(touched.length).toBeGreaterThan(0)
    expect(touched.every((call) => call.profile === 'local')).toBe(true)
  })

  it('creates a plain issue for a manual todo without tapd metadata', async () => {
    const { s, calls } = service({
      ...baseRoutes(),
      'issue create': () => issue(4, 'todo')
    })
    const created = await s.createIssue({ title: '核对退款', description: '核对退款接口', projectId: null, agentId: 'a1' })
    expect(created.identifier).toBe('JINB-4')
    expect(created.url).toBe('http://localhost:3000/jinbi/issues/JINB-4')
    const create = calls.find((c) => c.args[1] === 'create')!
    expect(create.args).toEqual(['issue', 'create', '--title', '核对退款', '--description-file', 'body.md', '--assignee-id', 'a1'])
    expect(create.body).toBe('核对退款接口')
    expect(calls.some((c) => c.args.includes('metadata'))).toBe(false)
  })

  it('creates the manual todo on the local profile, not the cloud fallback', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'issue create': () => issue(4, 'todo')
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : 'desktop-api.multica.ai')
    })
    await s.createIssue({ title: '核对退款', description: '核对退款接口', projectId: 'p1', agentId: 'a1' })
    const touched = f.calls.filter((call) => call.args[0] === 'workspace' || call.args[0] === 'project' || call.args[0] === 'agent' || call.args[1] === 'create')
    expect(touched.length).toBeGreaterThan(0)
    expect(touched.every((call) => call.profile === 'local')).toBe(true)
  })

  it('attaches a tapd item to an existing issue and comments the description', async () => {
    const { s, calls } = service({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue get': () => issue(3, 'in_progress'),
      'issue metadata set': () => ({}),
      'issue comment add': () => ({})
    })
    const worktreeNote = { cwd: 'D:/linked-tree', branch: 'feature/already-checked-out' }
    expect(await s.localIssueRepo('i3')).toBe(REPOS[0].id)
    const body = dispatchDescription({ repoPath: null, kind: 'bug', url: 'u', body: '描述内容', worktreeNote })
    const r = await s.dispatch({ tapdKey: 'bug:1', title: '标题', projectId: null, agentId: null, issueId: 'i3' }, body)
    expect(r.issue.identifier).toBe('JINB-3')
    expect(r.issue.tapdKey).toBe('bug:1')
    expect(r.warning).toBeUndefined()
    expect(calls.some((call) => call.args[1] === 'create')).toBe(false)
    expect(calls.find((call) => call.args[1] === 'metadata')?.args).toEqual([
      'issue',
      'metadata',
      'set',
      'i3',
      '--key',
      'tapd_key',
      '--value',
      'bug:1',
      '--type',
      'string'
    ])
    const comment = calls.find((call) => call.args[2] === 'add')?.body
    expect(comment).toContain('描述内容')
    expect(comment).toContain('`D:/linked-tree`')
    expect(comment).toContain('`feature/already-checked-out`')
  })

  it('refuses to attach an issue that already links another tapd item', async () => {
    const { s } = service({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue get': () => issue(3, 'todo', { metadata: { tapd_key: 'story:9' } })
    })
    await expect(s.dispatch({ tapdKey: 'bug:1', title: 't', projectId: null, agentId: null, issueId: 'i3' }, 'd')).rejects.toMatchObject({
      code: 'MULTICA_ISSUE_LINKED'
    })
  })

  it('reports a warning when tapd_key cannot be written', async () => {
    const { s } = service({
      ...baseRoutes(),
      'issue list': () => ({ issues: [], has_more: false }),
      'issue create': () => issue(9, 'todo'),
      'issue metadata set': () => {
        throw new AppError('MULTICA_ERROR', 'boom')
      }
    })
    const r = await s.dispatch({ tapdKey: 'story:1', title: 't', projectId: null, agentId: null }, 'd')
    expect(r.warning).toContain('JINB-9')
  })
})

describe('MulticaService comment / complete', () => {
  it('mentions the assigned agent at the end of the comment', async () => {
    const { s, calls } = service({ ...baseRoutes(), 'issue get': () => issue(3, 'in_review'), 'issue comment add': () => ({}) })
    await s.comment('JINB-3', '列名不对，改成「分账单号」')
    const add = calls.find((c) => c.args[2] === 'add')!
    expect(add.args).toEqual(['issue', 'comment', 'add', 'JINB-3', '--content-file', 'body.md'])
    expect(add.body).toBe('列名不对，改成「分账单号」\n\n[@前端开发](mention://agent/a1)')
  })

  it('does not mention anyone when a member is assigned', async () => {
    const { s, calls } = service({
      ...baseRoutes(),
      'issue get': () => issue(3, 'in_review', { assignee_type: 'member', assignee_id: 'm1' }),
      'issue comment add': () => ({})
    })
    await s.comment('JINB-3', '看一下')
    expect(calls.find((c) => c.args[2] === 'add')!.body).toBe('看一下')
  })

  it('marks done without starting a run', async () => {
    const { s, calls } = service({ ...baseRoutes(), 'issue status': () => null })
    await s.complete('JINB-3')
    expect(calls.at(-1)?.args).toEqual(['issue', 'status', 'JINB-3', 'done', '--no-start'])
    expect(calls.at(-1)?.workspaceId).toBe('w1')
  })

  it('closes a local issue and leaves an already finished one alone', async () => {
    let status = 'in_review'
    const f = fakeCli({
      ...baseRoutes(),
      'issue get': () => issue(3, status),
      'issue comment list': () => [],
      'issue status': () => {
        status = 'done'
        return null
      }
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : 'desktop-api.multica.ai')
    })
    expect(await s.closeLocal('JINB-3')).toBe('JINB-3')
    const marked = f.calls.filter((call) => call.args[1] === 'status')
    expect(marked).toHaveLength(1)
    expect(marked[0].args).toEqual(['issue', 'status', 'i3', 'done', '--no-start'])
    expect(marked[0].profile).toBe('local')
    expect(await s.closeLocal('JINB-3')).toBeNull()
    expect(f.calls.filter((call) => call.args[1] === 'status')).toHaveLength(1)
  })

  it('closes the local issue linked to a TAPD item', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'issue list': (args) => {
        const meta = args[args.indexOf('--metadata') + 1]
        if (meta !== 'tapd_key=story:9') return { issues: [], has_more: false }
        return { issues: [issue(5, 'todo', { metadata: { tapd_key: 'story:9' } })], has_more: false }
      },
      'issue status': () => null
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : 'desktop-api.multica.ai')
    })
    expect(await s.closeByTapd('story:9')).toBe('JINB-5')
    expect(f.calls.find((call) => call.args[1] === 'status')?.args).toEqual(['issue', 'status', 'i5', 'done', '--no-start'])
    expect(f.calls.filter((call) => call.args[0] === 'issue').every((call) => call.profile === 'local')).toBe(true)
    expect(await s.closeByTapd('story:missing')).toBeNull()
  })
})

describe('MulticaService.doneBetween', () => {
  it('keeps done issues updated in the local date range with the first paragraph of the agent conclusion', async () => {
    const done = [
      issue(1, 'done', { updated_at: '2026-10-16T04:00:00Z' }),
      issue(2, 'done', { updated_at: '2026-10-18T04:00:00Z' }),
      issue(3, 'done', { updated_at: '2026-10-23T04:00:00Z', assignee_type: null, assignee_id: null }),
      issue(4, 'done', { updated_at: '2026-10-24T04:00:00Z' })
    ]
    const { s, calls } = service({
      ...baseRoutes({ done }),
      'issue comment list': (args) =>
        args[3] === 'i2'
          ? [
              { id: 'c1', author_type: 'agent', author_id: 'a1', content: '旧结论', created_at: '2026-10-18T01:00:00Z' },
              { id: 'c2', author_type: 'agent', author_id: 'a1', content: '## 完成：列表改造\r\n\r\n已完成列表改造。\r\n\r\n细节：…', created_at: '2026-10-18T03:00:00Z' },
              { id: 'c3', author_type: 'member', author_id: 'm1', content: '好的', created_at: '2026-10-18T04:00:00Z' }
            ]
          : []
    })
    const issues = await s.doneBetween({ start: '2026-10-17', end: '2026-10-23' })
    expect(issues.map((i) => [i.identifier, i.conclusion])).toEqual([
      ['JINB-3', null],
      ['JINB-2', '已完成列表改造。']
    ])
    expect(calls.find((c) => c.args[0] === 'issue' && c.args[1] === 'list')?.args).toContain('done')
  })
})

describe('MulticaService.syncProjects', () => {
  it('creates the missing project and does not rewrite one that already has the path', async () => {
    const repos = [
      ...REPOS,
      { id: 'd:\\job\\code\\lvcc', repoPath: 'D:\\job\\code\\lvcc', obsidianLink: 'Projects/驴充充小程序/主页', available: true }
    ]
    const f = fakeCli({
      ...baseRoutes(),
      'project create': () => ({ id: 'p3', title: '驴充充小程序' }),
      'project resource list': () => [],
      'project resource add': () => ({ id: 'res' })
    })
    const s = new MulticaService(f.cli, { repos: () => repos, prefs: () => ({}) })
    const result = await s.syncProjects()
    expect(result.created).toEqual([{ title: '驴充充小程序' }])
    expect(result.updated).toEqual([])
    expect(result.unchanged).toBe(1)
    expect(result.failed).toEqual([])
    expect(result.directories).toEqual({ added: 2, updated: 0, unchanged: 0 })
    const create = f.calls.find((c) => c.args[1] === 'create')
    expect(create?.workspaceId).toBe('w1')
    expect(create?.args).toEqual(['project', 'create', '--title', '驴充充小程序', '--description', '代码仓库目录：D:\\job\\code\\lvcc'])
    const added = f.calls.filter((call) => call.args[1] === 'resource' && call.args[2] === 'add')
    expect(added.map((call) => call.args.at(-1))).toEqual(['in_place', 'in_place'])
  })

  it('updates an attached directory when the selected mode is worktree', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'project resource list': () => [
        {
          id: 'res1',
          resource_type: 'local_directory',
          resource_ref: { local_path: REPOS[0].repoPath, daemon_id: 'd1', execution_mode: 'in_place' }
        }
      ],
      'project resource update': () => ({ id: 'res1' })
    })
    const s = new MulticaService(f.cli, { repos: () => REPOS, prefs: () => ({ localDirectoryMode: 'worktree' }) })
    const result = await s.syncProjects()
    expect(result.directories).toEqual({ added: 0, updated: 1, unchanged: 0 })
    const update = f.calls.find((call) => call.args[2] === 'update')
    expect(update?.args).toContain('worktree')
    expect(update?.args).toContain('res1')
  })

  it('uses a per-project mode and leaves the default for projects without one', async () => {
    const f = fakeCli({
      ...baseRoutes(),
      'project resource list': () => [
        {
          id: 'res1',
          resource_type: 'local_directory',
          resource_ref: { local_path: REPOS[0].repoPath, daemon_id: 'd1', execution_mode: 'in_place' }
        }
      ],
      'project resource update': () => ({ id: 'res1' })
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({ localDirectoryModes: { p1: 'worktree' } })
    })
    const result = await s.syncProjects()
    expect(result.directories).toEqual({ added: 0, updated: 1, unchanged: 0 })
    expect(f.calls.find((call) => call.args[2] === 'update')?.args).toContain('worktree')
  })

  it('reads projects from the profile that serves the embedded page', async () => {
    const f = fakeCli(baseRoutes())
    const s = new MulticaService(f.cli, { repos: () => REPOS, prefs: () => ({}), webProfile: () => 'local' })
    const page = await s.webProjects()
    expect(page.slug).toBe('jinbi')
    expect(page.projects.find((item) => item.id === 'p1')?.repoId).toBe(REPOS[0].id)
    expect(f.calls.filter((call) => call.args[0] === 'project' || call.args[0] === 'workspace').every((call) => call.profile === 'local')).toBe(true)
  })

  it('lists open issues from the server showing the page', async () => {
    const f = fakeCli({
      ...baseRoutes({ in_review: [issue(3, 'in_review')] })
    })
    const s = new MulticaService(f.cli, {
      repos: () => REPOS,
      prefs: () => ({}),
      webProfile: (pageUrl) => (pageUrl?.startsWith('http://localhost:3000') ? 'local' : undefined)
    })
    const issues = await s.webIssues('http://localhost:3000/jinbi/issues')
    expect(issues.map((item) => item.identifier)).toEqual(['JINB-3'])
    expect(issues[0]?.repoId).toBe(REPOS[0].id)
    const listed = f.calls.filter((call) => call.args[0] === 'issue' && call.args[1] === 'list')
    expect(listed.length).toBeGreaterThan(0)
    expect(listed.every((call) => call.profile === 'local')).toBe(true)
  })
})

