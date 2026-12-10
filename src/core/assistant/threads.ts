import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AssistantSnapshot } from './loop'
import type { AssistantMessage, AssistantThreadSummary } from '../../shared/types'

const MAX_THREADS = 40
const TITLE_LIMIT = 28

export interface StoredThread extends AssistantSnapshot {
  id: string
  title: string
  updatedAt: number
}

interface ThreadFile {
  activeId: string | null
  threads: StoredThread[]
}

const EMPTY: ThreadFile = { activeId: null, threads: [] }

export function conversationTitle(messages: AssistantMessage[]): string {
  const text = messages.find((item) => item.role === 'user')?.text.replace(/\s+/g, ' ').trim() ?? ''
  if (!text) return '新对话'
  return text.length > TITLE_LIMIT ? `${text.slice(0, TITLE_LIMIT)}…` : text
}

function isHistItem(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const item = value as { role?: unknown; text?: unknown }
  return (item.role === 'user' || item.role === 'assistant' || item.role === 'tool') && typeof item.text === 'string'
}

function isMessage(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const item = value as { role?: unknown; text?: unknown }
  return (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string'
}

function isPending(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const pending = value as { name?: unknown; label?: unknown; summary?: unknown; args?: unknown }
  return typeof pending.name === 'string' && typeof pending.label === 'string' && typeof pending.summary === 'string' && !!pending.args && typeof pending.args === 'object' && !Array.isArray(pending.args)
}

function isThread(value: unknown): value is StoredThread {
  if (!value || typeof value !== 'object') return false
  const thread = value as Partial<StoredThread>
  return (
    typeof thread.id === 'string' &&
    typeof thread.title === 'string' &&
    typeof thread.updatedAt === 'number' &&
    Array.isArray(thread.hist) &&
    thread.hist.every(isHistItem) &&
    Array.isArray(thread.messages) &&
    thread.messages.every(isMessage) &&
    (thread.pending === null || isPending(thread.pending))
  )
}

export class AssistantThreadStore {
  private data: ThreadFile

  constructor(private readonly file: string) {
    this.data = this.read()
  }

  get activeId(): string | null {
    return this.data.activeId
  }

  summaries(): AssistantThreadSummary[] {
    return [...this.data.threads]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
  }

  get(id: string): StoredThread | null {
    return this.data.threads.find((thread) => thread.id === id) ?? null
  }

  setActive(id: string | null): void {
    this.data.activeId = id
    this.write()
  }

  save(thread: StoredThread): void {
    const rest = this.data.threads.filter((item) => item.id !== thread.id)
    this.data.threads = [thread, ...rest].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_THREADS)
    this.data.activeId = thread.id
    this.write()
  }

  remove(id: string): void {
    this.data.threads = this.data.threads.filter((thread) => thread.id !== id)
    if (this.data.activeId === id) this.data.activeId = null
    this.write()
  }

  private read(): ThreadFile {
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<ThreadFile>
      const threads = Array.isArray(parsed.threads) ? parsed.threads.filter(isThread) : []
      const activeId = typeof parsed.activeId === 'string' && threads.some((thread) => thread.id === parsed.activeId) ? parsed.activeId : null
      return { activeId, threads }
    } catch {
      return { ...EMPTY, threads: [] }
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data))
    renameSync(tmp, this.file)
  }
}
