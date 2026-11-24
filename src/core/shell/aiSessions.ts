import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { AiSession, AiSessionList, AiTool } from '../../shared/types'

const LIMIT = 20
const HEAD_BYTES = 128_000
const CODEX_SCAN = 300

export interface AiSessionRoots {
  claudeProjects: string
  codexHome: string
  cursorChats: string
}

export function defaultAiSessionRoots(home = homedir()): AiSessionRoots {
  return {
    claudeProjects: join(home, '.claude', 'projects'),
    codexHome: join(home, '.codex'),
    cursorChats: join(home, '.cursor', 'chats')
  }
}

/** Claude 用路径里的非字母数字换成连字符，作为项目目录名。 */
export function claudeProjectKey(cwd: string): string {
  return resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-')
}

/** cursor-agent 按工作目录绝对路径的 md5 分目录。 */
export function cursorChatKey(cwd: string): string {
  return createHash('md5').update(resolve(cwd)).digest('hex')
}

export function listAiSessions(tool: AiTool, cwd: string, roots: AiSessionRoots): AiSessionList {
  try {
    const sessions =
      tool === 'claude' ? listClaude(cwd, roots.claudeProjects) : tool === 'codex' ? listCodex(cwd, roots.codexHome) : listCursor(cwd, roots.cursorChats)
    return { listable: true, sessions }
  } catch {
    return { listable: false, sessions: [] }
  }
}

function listClaude(cwd: string, projectsRoot: string): AiSession[] {
  const dir = join(projectsRoot, claudeProjectKey(cwd))
  if (!existsSync(dir)) return []
  const sessions: AiSession[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.jsonl')) continue
    const file = join(dir, name)
    if (!statSync(file).isFile()) continue
    const found = claudeSession(file, name.slice(0, -'.jsonl'.length), cwd)
    if (found) sessions.push(found)
  }
  return newest(sessions)
}

function claudeSession(file: string, fallbackId: string, cwd: string): AiSession | null {
  let title = ''
  let updatedAt = ''
  let id = fallbackId
  let sessionCwd = ''
  for (const line of readHead(file).split('\n')) {
    if (!line.trim()) continue
    let row: ClaudeRow
    try {
      row = JSON.parse(line) as ClaudeRow
    } catch {
      continue
    }
    if (row.type !== 'user' || row.isMeta) continue
    const text = messageText(row.message?.content)
    if (!text) continue
    title = clip(text)
    updatedAt = row.timestamp || ''
    sessionCwd = row.cwd || ''
    if (row.sessionId && safeId(row.sessionId)) id = row.sessionId
    break
  }
  if (!title || !safeId(id)) return null
  if (sessionCwd && !samePath(sessionCwd, cwd)) return null
  return { id, title, cwd: sessionCwd || cwd, updatedAt: stamp(updatedAt, file) }
}

function listCodex(cwd: string, codexHome: string): AiSession[] {
  const sessionsDir = join(codexHome, 'sessions')
  if (!existsSync(sessionsDir)) return []
  const names = readCodexNames(join(codexHome, 'session_index.jsonl'))
  const files = walkJsonl(sessionsDir)
    .map((file) => ({ file, mtime: statSync(file).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, CODEX_SCAN)
  const sessions: AiSession[] = []
  for (const { file } of files) {
    const found = codexSession(file, cwd, names)
    if (found) sessions.push(found)
    if (sessions.length >= LIMIT) break
  }
  return newest(sessions)
}

function codexSession(file: string, cwd: string, names: Map<string, { title: string; updatedAt: string }>): AiSession | null {
  const line = readHead(file, 16_000).split('\n').find((item) => item.trim())
  if (!line) return null
  let row: CodexRow
  try {
    row = JSON.parse(line) as CodexRow
  } catch {
    return null
  }
  const id = row.payload?.id || row.payload?.session_id || ''
  const sessionCwd = row.payload?.cwd || ''
  if (!safeId(id) || !sessionCwd || !samePath(sessionCwd, cwd)) return null
  const named = names.get(id)
  return {
    id,
    title: clip(named?.title || '') || '未命名对话',
    cwd: sessionCwd,
    updatedAt: stamp(named?.updatedAt || row.payload?.timestamp || row.timestamp || '', file)
  }
}

function readCodexNames(indexFile: string): Map<string, { title: string; updatedAt: string }> {
  const names = new Map<string, { title: string; updatedAt: string }>()
  if (!existsSync(indexFile)) return names
  for (const line of readFileSync(indexFile, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line) as { id?: string; thread_name?: string; updated_at?: string }
      if (!row.id) continue
      names.set(row.id, { title: row.thread_name?.trim() || '', updatedAt: row.updated_at || '' })
    } catch {
      // 坏行跳过，剩下的还能用
    }
  }
  return names
}

function listCursor(cwd: string, chatsRoot: string): AiSession[] {
  const dir = join(chatsRoot, cursorChatKey(cwd))
  if (!existsSync(dir)) return []
  const sessions: AiSession[] = []
  for (const name of readdirSync(dir)) {
    const folder = join(dir, name)
    if (!statSync(folder).isDirectory() || !safeId(name)) continue
    const found = cursorSession(folder, name, cwd)
    if (found) sessions.push(found)
  }
  return newest(sessions)
}

function cursorSession(folder: string, id: string, cwd: string): AiSession | null {
  const metaFile = join(folder, 'meta.json')
  if (!existsSync(metaFile)) return null
  let meta: { cwd?: string; updatedAtMs?: number; createdAtMs?: number }
  try {
    meta = JSON.parse(readFileSync(metaFile, 'utf8')) as { cwd?: string; updatedAtMs?: number; createdAtMs?: number }
  } catch {
    return null
  }
  if (meta.cwd && !samePath(meta.cwd, cwd)) return null
  let title = ''
  const historyFile = join(folder, 'prompt_history.json')
  if (existsSync(historyFile)) {
    try {
      const history = JSON.parse(readFileSync(historyFile, 'utf8')) as unknown
      if (Array.isArray(history)) {
        const first = history.find((item) => typeof item === 'string' && item.trim())
        if (typeof first === 'string') title = clip(first)
      }
    } catch {
      title = ''
    }
  }
  const ms = meta.updatedAtMs || meta.createdAtMs
  return {
    id,
    title: title || '未命名对话',
    cwd: meta.cwd || cwd,
    updatedAt: ms ? new Date(ms).toISOString() : stamp('', metaFile)
  }
}

function newest(sessions: AiSession[]): AiSession[] {
  return sessions.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, LIMIT)
}

function walkJsonl(dir: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) found.push(...walkJsonl(full))
    else if (name.endsWith('.jsonl')) found.push(full)
  }
  return found
}

function readHead(file: string, max = HEAD_BYTES): string {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(max)
    const n = readSync(fd, buf, 0, max, 0)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      const text = (block as { text?: unknown }).text
      return typeof text === 'string' ? text : ''
    })
    .filter(Boolean)
    .join(' ')
}

function clip(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 80)
}

function safeId(id: string): boolean {
  return /^[A-Za-z0-9_-]{8,80}$/.test(id)
}

function samePath(a: string, b: string): boolean {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function stamp(value: string, file: string): string {
  const parsed = Date.parse(value)
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString()
  return new Date(statSync(file).mtimeMs).toISOString()
}

interface ClaudeRow {
  type?: string
  isMeta?: boolean
  timestamp?: string
  cwd?: string
  sessionId?: string
  message?: { content?: unknown }
}

interface CodexRow {
  timestamp?: string
  payload?: { id?: string; session_id?: string; cwd?: string; timestamp?: string }
}
