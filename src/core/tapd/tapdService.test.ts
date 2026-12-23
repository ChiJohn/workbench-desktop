import { beforeEach, describe, expect, it } from 'vitest'
import { TapdClient } from './tapdClient'
import { TapdService } from './tapdService'

const ME = '陈志强'

interface Call {
  method: string
  path: string
  params: Record<string, string>
}

/** 一个按路径路由的假 TAPD；fail 中的项目返回错误 */
function fakeTapd(fail: string[] = []) {
  const calls: Call[] = []
  const ok = (data: unknown) => new Response(JSON.stringify({ status: 1, data, info: 'success' }))
  const wrap = (entity: string, rows: object[]) => rows.map((r) => ({ [entity]: r }))
  const fn = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const params = Object.fromEntries(
      init.method === 'POST' ? new URLSearchParams(String(init.body)) : url.searchParams
    ) as Record<string, string>
    calls.push({ method: init.method ?? 'GET', path: url.pathname, params })
    const ws = params.workspace_id
    if (ws && fail.includes(ws)) return new Response(JSON.stringify({ status: 0, info: '无权限' }))
    switch (url.pathname) {
      case '/users/info':
        return ok({ nick: ME })
      case '/workspaces/user_participant_projects':
        return ok([
          { Workspace: { id: '1', name: '多经项目', category: 'project' } },
          { Workspace: { id: '2', name: '白驹充电', category: 'project' } },
          { Workspace: { id: '3', name: '物业集团', category: 'organization' } },
          { Workspace: { id: '4', name: '示例空间', category: 'mini_project' } }
        ])
      case '/workflows/status_map':
        return ok(
          params.system === 'story'
            ? { status_4: '未启动', status_6: '研发中', status_8: '已上线' }
            : { new: '新', resolved: '已解决', rejected: '已拒绝', closed: '已关闭' }
        )
      case '/workflows/last_steps':
        return ok(params.system === 'story' ? { status_8: '已上线' } : { closed: '已关闭' })
      case '/iterations':
        return ok(params.id.split(',').map((id) => ({ Iteration: { id, name: `迭代${id}` } })))
      case '/stories':
        if (params.id) return ok(wrap('Story', [{ id: params.id, description: '<p>正文</p>' }]))
        return ok(
          wrap('Story', [
            { id: `${ws}01`, workspace_id: ws, name: '未启动需求', status: 'status_4', owner: `a;${ME};`, iteration_id: 'it1', created: '2026-10-22 09:00:00', modified: '2026-10-23 10:00:00', workitem_type_id: 'wt' },
            { id: `${ws}02`, workspace_id: ws, name: '已上线需求', status: 'status_8', owner: `${ME};`, iteration_id: 'it1', modified: '2026-10-22 10:00:00' },
            { id: `${ws}03`, workspace_id: ws, name: '模糊匹配', status: 'status_4', owner: `${ME}2;`, iteration_id: '0', modified: '2026-10-21 10:00:00' }
          ])
        )
      case '/bugs':
        return ok(
          wrap('Bug', [
            { id: `${ws}11`, workspace_id: ws, title: '新缺陷', status: 'new', current_owner: `${ME};`, reporter: ws === '1' ? '王测试;' : '', iteration_id: '0', modified: '2026-10-24 09:00:00' },
            { id: `${ws}12`, workspace_id: ws, title: '已关闭', status: 'closed', current_owner: `${ME};`, iteration_id: '0', modified: '2026-10-20 09:00:00' },
            { id: `${ws}13`, workspace_id: ws, title: '我修的已转测', status: 'closed', current_owner: '测试;', fixer: ME, iteration_id: '0', modified: '2026-10-19 09:00:00' }
          ])
        )
      case '/tasks':
        return ok(
          wrap('Task', [
            { id: `${ws}21`, name: '进行中任务', status: 'progressing', owner: `${ME};`, iteration_id: 'it2', story_id: `${ws}01`, created: '2026-10-21 09:00:00', modified: '2026-10-23 11:00:00' },
            { id: `${ws}22`, name: '已完成任务', status: 'done', owner: `${ME};`, iteration_id: 'it2', modified: '2026-10-23 12:00:00' }
          ])
        )
      case '/comments':
        if (params.description.includes('写失败')) return new Response(JSON.stringify({ status: 0, info: '评论失败' }))
        return ok({ Comment: { id: 'c1' } })
      case '/workflows/all_transitions':
        if (params.system === 'bug') {
          return ok([
            { StepPrevious: 'new', StepNext: 'resolved', Appendfield: [] },
            { StepPrevious: 'new', StepNext: 'rejected', Appendfield: [] }
          ])
        }
        return ok([
          { StepPrevious: 'status_4', StepNext: 'status_6', Appendfield: [{ FieldName: 'owner', Notnull: 'no' }] },
          { StepPrevious: 'status_4', StepNext: 'status_8', Appendfield: [{ FieldName: 'version', FieldLabel: '版本', Notnull: 'yes' }] },
          { StepPrevious: 'status_4', StepNext: 'status_4', Appendfield: [] },
          { StepPrevious: 'status_6', StepNext: 'end', Appendfield: [] }
        ])
    }
    return new Response(JSON.stringify({ status: 0, info: `unknown ${url.pathname}` }))
  }) as unknown as typeof fetch
  return { fn, calls }
}

let tapd: ReturnType<typeof fakeTapd>
let disabled: string[]
let service: TapdService

const make = (fail: string[] = []) => {
  tapd = fakeTapd(fail)
  disabled = []
  service = new TapdService(new TapdClient({ token: () => 't', fetch: tapd.fn }), { disabledWorkspaces: () => disabled })
}

beforeEach(() => make())

describe('TapdService.board', () => {
  it('collects my unfinished items across enabled workspaces', async () => {
    const board = await service.board()
    expect(board.user).toBe(ME)
    expect(board.workspaces).toEqual([
      { id: '1', name: '多经项目', enabled: true },
      { id: '2', name: '白驹充电', enabled: true }
    ])
    expect(board.errors).toEqual([])
    const ws1 = board.items.filter((i) => i.workspaceId === '1')
    expect(ws1.map((i) => i.title)).toEqual(expect.arrayContaining(['新缺陷', '进行中任务', '未启动需求']))
    expect(ws1).toHaveLength(3)
    const story = ws1.find((i) => i.kind === 'story')
    expect(story).toMatchObject({ statusLabel: '未启动', iterationName: '迭代it1', workspaceName: '多经项目' })
    expect(ws1.find((i) => i.kind === 'task')).toMatchObject({ workspaceId: '1', statusLabel: '进行中', storyId: '101' })
  })

  it('sorts by creation time across projects, using the item key for ties and putting missing dates last', async () => {
    const board = await service.board()
    expect(board.items.map((item) => item.key)).toEqual([
      'story:101', 'story:201', 'task:121', 'task:221', 'bug:111', 'bug:211'
    ])
    expect(board.items[0]).toMatchObject({ created: '2026-10-22 09:00:00', modified: '2026-10-23 10:00:00' })
    for (const entity of ['/stories', '/bugs', '/tasks']) {
      expect(tapd.calls.find((call) => call.path === entity)?.params.fields.split(',')).toContain('created')
    }
  })

  it('caches metadata between refreshes and clears it on force', async () => {
    await service.board()
    const metaCalls = () => tapd.calls.filter((c) => c.path.startsWith('/workflows') || c.path === '/iterations').length
    const first = metaCalls()
    await service.board()
    expect(metaCalls()).toBe(first)
    await service.board(true)
    expect(metaCalls()).toBe(first * 2)
  })

  it('skips disabled workspaces and isolates failures', async () => {
    make(['2'])
    let board = await service.board()
    expect(board.errors).toEqual([{ workspaceId: '2', workspaceName: '白驹充电', message: 'TAPD：无权限' }])
    expect(board.items.every((i) => i.workspaceId === '1')).toBe(true)
    disabled = ['1']
    board = await service.board()
    expect(board.workspaces.find((w) => w.id === '1')?.enabled).toBe(false)
    expect(tapd.calls.filter((c) => c.path === '/stories' && c.params.workspace_id === '1')).toHaveLength(1)
  })
})

describe('TapdService.history', () => {
  const range = { start: '2026-10-17', end: '2026-10-23' }

  it('collects items I handled in the range, finished or not, including bugs I fixed', async () => {
    const { items, errors } = await service.history(range)
    expect(errors).toEqual([])
    const ws1 = items.filter((i) => i.workspaceId === '1')
    expect(ws1.map((i) => `${i.key}:${i.statusLabel}:${i.done}`).sort()).toEqual([
      'bug:111:新:false',
      'bug:112:已关闭:true',
      'bug:113:已关闭:true',
      'story:101:未启动:false',
      'story:102:已上线:true',
      'task:121:进行中:false',
      'task:122:已完成:true'
    ])
    const stories = tapd.calls.find((c) => c.path === '/stories' && c.params.workspace_id === '1')
    expect(stories?.params).toMatchObject({ owner: ME, modified: '2026-10-17~2026-10-23' })
    const bugQueries = tapd.calls.filter((c) => c.path === '/bugs' && c.params.workspace_id === '1').map((c) => c.params.fixer ?? c.params.current_owner)
    expect(bugQueries.sort()).toEqual([ME, ME])
  })

  it('isolates failing workspaces', async () => {
    make(['2'])
    const { items, errors } = await service.history(range)
    expect(errors).toEqual([{ workspaceId: '2', workspaceName: '白驹充电', message: 'TAPD：无权限' }])
    expect(items.every((i) => i.workspaceId === '1')).toBe(true)
  })
})

describe('TapdService.detail and transition', () => {
  it('returns the description and allowed transitions', async () => {
    await service.board()
    const detail = await service.detail('story:101')
    expect(detail.description).toBe('正文')
    expect(detail.transitions).toEqual([
      { to: 'status_6', label: '研发中', blockedBy: [] },
      { to: 'status_8', label: '已上线', blockedBy: ['版本'] }
    ])
  })

  it('groups batch targets by status label and skips blocked steps', async () => {
    await service.board()
    const options = await service.transitionOptions(['story:101', 'bug:111', 'task:121'])
    expect(options.find((item) => item.label === '研发中')?.targets).toEqual([{ key: 'story:101', to: 'status_6' }])
    expect(options.find((item) => item.label === '已解决')?.targets).toEqual([{ key: 'bug:111', to: 'resolved' }])
    expect(options.find((item) => item.label === '已完成')?.targets).toEqual([{ key: 'task:121', to: 'done' }])
    expect(options.some((item) => item.label === '已上线')).toBe(false)
  })

  it('offers fixed transitions for tasks', async () => {
    await service.board()
    const detail = await service.detail('task:121')
    expect(detail.transitions.map((t) => t.to)).toEqual(['open', 'done'])
  })

  it('posts an allowed transition and rejects others', async () => {
    await service.board()
    await service.transition('story:101', 'status_6')
    const post = tapd.calls.find((c) => c.method === 'POST')
    expect(post).toEqual({
      method: 'POST',
      path: '/stories',
      params: { workspace_id: '1', id: '101', status: 'status_6', current_user: ME }
    })
    await expect(service.transition('story:101', 'status_8')).rejects.toMatchObject({ code: 'TAPD_TRANSITION_NOT_ALLOWED' })
    await expect(service.transition('story:101', 'status_99')).rejects.toMatchObject({ code: 'TAPD_TRANSITION_NOT_ALLOWED' })
    expect(tapd.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  })

  it('assigns a resolved bug back to its creator', async () => {
    await service.board()
    await service.transition('bug:111', 'resolved')
    const post = tapd.calls.find((c) => c.method === 'POST')
    expect(post?.params).toMatchObject({
      workspace_id: '1',
      id: '111',
      status: 'resolved',
      current_user: ME,
      current_owner: '王测试'
    })
  })

  it('refuses to resolve a bug that has no creator', async () => {
    await service.board()
    await expect(service.transition('bug:211', 'resolved')).rejects.toMatchObject({ code: 'TAPD_NO_CREATOR' })
    expect(tapd.calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('assigns a rejected bug back to its creator and refuses when creator is missing', async () => {
    await service.board()
    await service.transition('bug:111', 'rejected')
    const post = tapd.calls.find((c) => c.method === 'POST')
    expect(post?.params).toMatchObject({
      workspace_id: '1',
      id: '111',
      status: 'rejected',
      current_user: ME,
      current_owner: '王测试'
    })
    await expect(service.transition('bug:211', 'rejected')).rejects.toMatchObject({ code: 'TAPD_NO_CREATOR' })
  })

  it('writes an optional remark as a TAPD comment after the status changes', async () => {
    await service.board()
    await service.transition('story:101', 'status_6', '已联调\n通过')
    const posts = tapd.calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.path)).toEqual(['/stories', '/comments'])
    expect(posts[1].params).toEqual({
      workspace_id: '1',
      entry_type: 'stories',
      entry_id: '101',
      author: ME,
      description: '<p>已联调<br>通过</p>'
    })

    await service.transition('bug:111', 'resolved', '已修复')
    expect(tapd.calls.filter((c) => c.method === 'POST').at(-1)?.params).toMatchObject({ entry_type: 'bug_remark', entry_id: '111', description: '<p>已修复</p>' })

    await service.transition('task:121', 'done', '做完了')
    expect(tapd.calls.filter((c) => c.method === 'POST').at(-1)?.params).toMatchObject({ entry_type: 'tasks', entry_id: '121', description: '<p>做完了</p>' })
  })

  it('skips the comment when the remark is blank', async () => {
    await service.board()
    await service.transition('story:101', 'status_6', '  \n ')
    expect(tapd.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/stories'])
  })

  it('keeps the new status when the remark fails to post', async () => {
    await service.board()
    await expect(service.transition('story:101', 'status_6', '写失败')).rejects.toMatchObject({
      code: 'TAPD_COMMENT_FAILED',
      message: expect.stringContaining('研发中')
    })
    expect(service.item('story:101').status).toBe('status_6')
  })

  it('treats done tasks and resolved bugs as closing, and in-progress stories as open', async () => {
    await service.board()
    expect(await service.closingStatus('story:101')).toBe(false)
    await service.transition('bug:111', 'resolved')
    expect(await service.closingStatus('bug:111')).toBe(true)
    await service.transition('task:121', 'done')
    expect(await service.closingStatus('task:121')).toBe(true)
  })

  it('requires the item to be on the board', async () => {
    await expect(service.detail('story:nope')).rejects.toMatchObject({ code: 'TAPD_ITEM_NOT_FOUND' })
  })
})
