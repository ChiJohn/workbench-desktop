import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { aiLaunchLine, aiTabTitle, dirsMatch } from '../../shared/aiTerminal'
import { claudeProjectKey, cursorChatKey, listAiSessions, type AiSessionRoots } from './aiSessions'

const CLAUDE_ID = '11111111-1111-4111-8111-111111111111'
const CODEX_ID = '22222222-2222-4222-8222-222222222222'
const CURSOR_ID = '33333333-3333-4333-8333-333333333333'
const cwd = resolve('D:/repo/app')

let root: string

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

async function roots(): Promise<AiSessionRoots> {
  root = await mkdtemp(join(tmpdir(), 'ai-sessions-'))
  const made: AiSessionRoots = {
    claudeProjects: join(root, 'claude'),
    codexHome: join(root, 'codex'),
    cursorChats: join(root, 'cursor')
  }
  await mkdir(made.claudeProjects, { recursive: true })
  await mkdir(join(made.codexHome, 'sessions', '2026'), { recursive: true })
  await mkdir(made.cursorChats, { recursive: true })
  return made
}

describe('ai launch line', () => {
  it('starts a new tool, resumes an id, or opens the tool picker', () => {
    expect(aiLaunchLine('claude', 'new')).toBe('claude')
    expect(aiLaunchLine('codex', 'picker')).toBe('codex resume')
    expect(aiLaunchLine('cursor', 'picker')).toBe('cursor-agent --resume')
    expect(aiLaunchLine('claude', 'resume', CLAUDE_ID)).toBe(`claude --resume ${CLAUDE_ID}`)
    expect(aiLaunchLine('codex', 'resume', CODEX_ID)).toBe(`codex resume ${CODEX_ID}`)
    expect(aiLaunchLine('cursor', 'resume', 'not an id')).toBeNull()
  })

  it('treats slash differences as the same directory', () => {
    expect(dirsMatch('D:\\job\\code\\app\\', 'd:/job/code/app')).toBe(true)
    expect(dirsMatch('D:\\job\\code\\app', 'D:\\job\\code\\other')).toBe(false)
  })

  it('puts the detail after the tool name', () => {
    expect(aiTabTitle('claude', '修好按钮')).toBe('Claude · 修好按钮')
    expect(aiTabTitle('cursor', null)).toBe('cursor-agent')
  })
})

describe('listAiSessions', () => {
  it('names claude projects by sanitized path and skips meta prompts', async () => {
    const made = await roots()
    expect(claudeProjectKey(cwd)).not.toMatch(/[:\\/]/)
    const dir = join(made.claudeProjects, claudeProjectKey(cwd))
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, `${CLAUDE_ID}.jsonl`),
      [
        JSON.stringify({ type: 'user', isMeta: true, message: { content: '忽略' }, cwd, sessionId: CLAUDE_ID, timestamp: '2026-01-01T00:00:00.000Z' }),
        JSON.stringify({
          type: 'user',
          message: { content: [{ type: 'text', text: '修好终端按钮' }] },
          cwd,
          sessionId: CLAUDE_ID,
          timestamp: '2026-01-02T00:00:00.000Z'
        })
      ].join('\n')
    )
    await mkdir(join(made.claudeProjects, claudeProjectKey(resolve('D:/other'))), { recursive: true })
    await writeFile(
      join(made.claudeProjects, claudeProjectKey(resolve('D:/other')), `${CODEX_ID}.jsonl`),
      JSON.stringify({ type: 'user', message: { content: '别的仓库' }, cwd: resolve('D:/other'), sessionId: CODEX_ID, timestamp: '2026-02-01T00:00:00.000Z' })
    )

    const listed = listAiSessions('claude', cwd, made)
    expect(listed.listable).toBe(true)
    expect(listed.sessions).toEqual([
      { id: CLAUDE_ID, title: '修好终端按钮', cwd, updatedAt: '2026-01-02T00:00:00.000Z' }
    ])
  })

  it('keeps codex sessions whose first record is this directory', async () => {
    const made = await roots()
    await writeFile(
      join(made.codexHome, 'session_index.jsonl'),
      JSON.stringify({ id: CODEX_ID, thread_name: '修登录', updated_at: '2026-03-01T00:00:00.000Z' }) + '\n'
    )
    await writeFile(
      join(made.codexHome, 'sessions', '2026', 'match.jsonl'),
      JSON.stringify({ timestamp: '2026-03-01T00:00:00.000Z', type: 'session_meta', payload: { id: CODEX_ID, cwd } })
    )
    await writeFile(
      join(made.codexHome, 'sessions', '2026', 'other.jsonl'),
      JSON.stringify({ type: 'session_meta', payload: { id: CLAUDE_ID, cwd: resolve('D:/other') } })
    )

    const listed = listAiSessions('codex', cwd, made)
    expect(listed.sessions.map((item) => item.id)).toEqual([CODEX_ID])
    expect(listed.sessions[0]?.title).toBe('修登录')
  })

  it('reads cursor-agent chats from the directory hash', async () => {
    const made = await roots()
    const folder = join(made.cursorChats, cursorChatKey(cwd), CURSOR_ID)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'meta.json'), JSON.stringify({ cwd, updatedAtMs: Date.parse('2026-04-01T00:00:00.000Z') }))
    await writeFile(join(folder, 'prompt_history.json'), JSON.stringify(['看看历史', '下一句']))

    const listed = listAiSessions('cursor', cwd, made)
    expect(listed.sessions).toEqual([
      { id: CURSOR_ID, title: '看看历史', cwd, updatedAt: '2026-04-01T00:00:00.000Z' }
    ])
  })

  it('reports an empty list when this directory has no sessions yet', async () => {
    const made = await roots()
    expect(listAiSessions('claude', cwd, made)).toEqual({ listable: true, sessions: [] })
  })
})
