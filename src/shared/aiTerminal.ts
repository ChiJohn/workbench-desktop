import type { AiTool } from './types'

export const AI_TOOLS: { value: AiTool; label: string }[] = [
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
  { value: 'cursor', label: 'cursor-agent' }
]

const BINS: Record<AiTool, string> = {
  claude: 'claude',
  codex: 'codex',
  cursor: 'cursor-agent'
}

const SESSION_ID = /^[A-Za-z0-9_-]{8,80}$/

/** 写进交互式终端的一行命令。编号不合规则时返回 null，避免把原文送进 shell。 */
export function aiLaunchLine(tool: AiTool, action: 'new' | 'resume' | 'picker', sessionId?: string | null): string | null {
  const bin = BINS[tool]
  if (action === 'new') return bin
  if (action === 'picker') return tool === 'codex' ? `${bin} resume` : `${bin} --resume`
  const id = sessionId?.trim() ?? ''
  if (!SESSION_ID.test(id)) return null
  return tool === 'codex' ? `${bin} resume ${id}` : `${bin} --resume ${id}`
}

/** 终端 cwd 和仓库目录是否同一个文件夹。 */
export function dirsMatch(left: string, right: string): boolean {
  const norm = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return norm(left) === norm(right)
}

export function aiTabTitle(tool: AiTool, detail: string | null | undefined): string {
  const label = AI_TOOLS.find((item) => item.value === tool)?.label ?? tool
  const text = detail?.replace(/\s+/g, ' ').trim()
  return text ? `${label} · ${text.slice(0, 40)}` : label
}

/** Keep locally prepared Multica notes independent of terminal AI task bindings. */
export const multicaWorktreeKey = (tapdKey: string): string => `multica:${tapdKey}`
