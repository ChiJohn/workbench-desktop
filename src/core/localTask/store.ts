import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AppError } from '../result'
import type { LocalTask, LocalTaskStatus } from '../../shared/types'

const STATUSES = new Set<LocalTaskStatus>(['todo', 'doing', 'done'])

function readTask(value: unknown): LocalTask | null {
  if (!value || typeof value !== 'object') return null
  const task = value as Partial<LocalTask>
  if (
    typeof task.id !== 'string' ||
    typeof task.title !== 'string' ||
    typeof task.note !== 'string' ||
    (task.status !== 'todo' && task.status !== 'doing' && task.status !== 'done') ||
    typeof task.createdAt !== 'number' ||
    typeof task.updatedAt !== 'number' ||
    (task.issue != null && typeof task.issue !== 'string')
  ) {
    return null
  }
  return {
    id: task.id,
    title: task.title,
    note: task.note,
    status: task.status,
    ...(task.pinned === true ? { pinned: true } : {}),
    issue: task.issue ?? null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt
  }
}

export class LocalTaskStore {
  private tasks: LocalTask[]
  private readonly removed = new Map<string, LocalTask>()

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now
  ) {
    this.tasks = this.read()
  }

  list(): LocalTask[] {
    return [...this.tasks].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.createdAt - a.createdAt || b.updatedAt - a.updatedAt)
  }

  add(input: { title: string; note?: string }): LocalTask[] {
    const title = input.title.trim()
    if (!title) throw new AppError('LOCAL_TASK_EMPTY', '任务标题不能为空')
    const stamp = this.now()
    this.tasks.unshift({
      id: randomUUID(),
      title,
      note: (input.note ?? '').trim(),
      status: 'todo',
      issue: null,
      createdAt: stamp,
      updatedAt: stamp
    })
    this.write()
    return this.list()
  }

  update(id: string, patch: { title?: string; note?: string; status?: LocalTaskStatus; pinned?: boolean }): LocalTask[] {
    const current = this.tasks.find((item) => item.id === id)
    if (!current) throw new AppError('LOCAL_TASK_NOT_FOUND', '没有这条任务')
    const task = { ...current }
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new AppError('LOCAL_TASK_EMPTY', '任务标题不能为空')
      task.title = title
    }
    if (patch.note !== undefined) task.note = patch.note.trim()
    if (patch.status !== undefined) {
      if (!STATUSES.has(patch.status)) throw new AppError('LOCAL_TASK_STATUS', '状态不正确')
      task.status = patch.status
    }
    if (patch.pinned === true) task.pinned = true
    if (patch.pinned === false) delete task.pinned
    task.updatedAt = this.now()
    this.write(this.tasks.map((item) => item.id === id ? task : item))
    return this.list()
  }

  markDispatched(id: string, identifier: string): LocalTask[] {
    const task = this.tasks.find((item) => item.id === id)
    if (!task) throw new AppError('LOCAL_TASK_NOT_FOUND', '没有这条任务')
    if (task.issue) throw new AppError('LOCAL_TASK_ALREADY_DISPATCHED', `已派单 ${task.issue}`)
    task.issue = identifier
    task.updatedAt = this.now()
    this.write()
    return this.list()
  }

  remove(id: string): LocalTask[] {
    const task = this.tasks.find((item) => item.id === id)
    if (!task) throw new AppError('LOCAL_TASK_NOT_FOUND', '没有这条任务')
    this.write(this.tasks.filter((item) => item.id !== id))
    this.removed.set(id, task)
    if (this.removed.size > 20) this.removed.delete(this.removed.keys().next().value!)
    return this.list()
  }

  restore(id: string): LocalTask[] {
    if (this.tasks.some((item) => item.id === id)) return this.list()
    const task = this.removed.get(id)
    if (!task) throw new AppError('LOCAL_TASK_NOT_FOUND', '这条任务已无法撤销删除')
    this.write([task, ...this.tasks])
    this.removed.delete(id)
    return this.list()
  }

  private read(): LocalTask[] {
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as { tasks?: unknown }
      return Array.isArray(parsed.tasks) ? parsed.tasks.flatMap((item) => {
        const task = readTask(item)
        return task ? [task] : []
      }) : []
    } catch {
      return []
    }
  }

  private write(tasks = this.tasks): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify({ tasks }))
    renameSync(tmp, this.file)
    this.tasks = tasks
  }
}
