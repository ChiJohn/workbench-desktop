import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalTaskStore } from './store'

describe('local tasks', () => {
  let dir = ''

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  function store(now = () => 10) {
    dir = mkdtempSync(join(tmpdir(), 'wb-local-task-'))
    return new LocalTaskStore(join(dir, 'tasks.json'), now)
  }

  it('rejects an empty title', () => {
    expect(() => store().add({ title: '  ' })).toThrow(/不能为空/)
  })

  it('creates a task and keeps the edit after reopening the file', () => {
    let now = 10
    const tasks = store(() => now)
    const [created] = tasks.add({ title: ' 写检索 ', note: ' 先列页面 ' })
    expect(created?.title).toBe('写检索')
    expect(created?.note).toBe('先列页面')
    expect(created?.status).toBe('todo')
    expect(created?.issue).toBeNull()
    now = 20
    const [updated] = tasks.update(created!.id, { status: 'doing' })
    expect(updated?.status).toBe('doing')
    expect(updated?.updatedAt).toBe(20)
    const again = new LocalTaskStore(join(dir, 'tasks.json'))
    expect(again.list()[0]?.status).toBe('doing')
  })

  it('removes a task and ignores a broken file', () => {
    const tasks = store()
    const [created] = tasks.add({ title: '临时' })
    expect(tasks.remove(created!.id)).toEqual([])
    expect(() => tasks.remove(created!.id)).toThrow(/没有这条任务/)
    writeFileSync(join(dir, 'tasks.json'), 'nope', 'utf8')
    expect(new LocalTaskStore(join(dir, 'tasks.json')).list()).toEqual([])
  })

  it('pins tasks persistently and restores a deleted task with the same identity and issue', () => {
    const tasks = store()
    const [older] = tasks.add({ title: '旧任务' })
    tasks.add({ title: '新任务' })
    tasks.update(older!.id, { pinned: true, title: '编辑后的旧任务' })
    tasks.markDispatched(older!.id, 'JIN-9')
    const reopened = new LocalTaskStore(join(dir, 'tasks.json'))
    const [pinned] = reopened.list()
    expect(pinned).toMatchObject({ id: older!.id, pinned: true, title: '编辑后的旧任务' })
    reopened.remove(older!.id)
    expect(reopened.restore(older!.id)[0]).toEqual(pinned)
    expect(new LocalTaskStore(join(dir, 'tasks.json')).list()[0]).toEqual(pinned)
    expect(reopened.restore(older!.id)[0]).toEqual(pinned)
  })

  it('remembers the dispatched issue and still reads tasks saved before that field existed', () => {
    const tasks = store()
    const [created] = tasks.add({ title: '接手页面' })
    const [marked] = tasks.markDispatched(created!.id, 'JIN-9')
    expect(marked?.issue).toBe('JIN-9')
    expect(() => tasks.markDispatched(created!.id, 'JIN-10')).toThrow(/已派单 JIN-9/)
    writeFileSync(
      join(dir, 'tasks.json'),
      JSON.stringify({ tasks: [{ id: 'old', title: '旧任务', note: '', status: 'todo', createdAt: 1, updatedAt: 1 }] }),
      'utf8'
    )
    expect(new LocalTaskStore(join(dir, 'tasks.json')).list()[0]?.issue).toBeNull()
  })
})
