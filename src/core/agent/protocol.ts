import type { AgentChatMode, AgentModelOption, AgentProvider, AgentToolCall } from '../../shared/types'

/**
 * 标准 ACP (Agent Client Protocol) stdio 传输配置预留。
 * 后续接入原生支持 `--acp` / `acp` 的 CLI（如 gemini --acp / opencode acp）时直接实现 AgentAdapter。
 */
export interface AcpStdioConfig {
  command: string
  args: string[]
  env?: Record<string, string>
}

export interface AgentTurnContext {
  sessionId: string
  messageId: string
  cwd: string
  mode: AgentChatMode
  selectedModel?: string | null
  remoteSessionId: string | null
  prompt: string
  emit(event: ParsedAgentDelta): void
}

export type ParsedAgentDelta =
  | { kind: 'meta'; model?: string; remoteSessionId?: string }
  | { kind: 'thinking_delta'; text: string }
  | { kind: 'message_delta'; text: string }
  | { kind: 'message_replace'; text: string }
  | { kind: 'tool_call'; tool: AgentToolCall }
  | { kind: 'result'; ok: boolean; text: string }

export interface AgentAdapter {
  readonly id: AgentProvider
  readonly label: string
  runTurn(ctx: AgentTurnContext): Promise<void>
  cancel(sessionId: string): Promise<void>
  disposeAll(): Promise<void>
}

export function buildCursorChatArgs(input: {
  scriptPath: string
  cwd: string
  mode: AgentChatMode
  model?: string | null
  remoteSessionId: string | null
  prompt: string
}): string[] {
  const args = [
    input.scriptPath,
    '-p',
    '--output-format',
    'stream-json',
    '--stream-partial-output',
    '--trust',
    '--workspace',
    input.cwd
  ]
  if (input.mode === 'ask') args.push('--mode', 'ask')
  const model = input.model?.trim()
  if (model && model !== 'auto') args.push('--model', model)
  if (input.remoteSessionId) args.push('--resume', input.remoteSessionId)
  args.push(input.prompt)
  return args
}

/** 构造「在终端打开」时写入交互式 Shell 的启动命令 */
export function buildAgentTerminalCommand(
  provider: AgentProvider,
  remoteSessionId?: string | null,
  opts?: { shellKind?: 'powershell' | 'bash' | 'cmd'; cursorDir?: string | null; model?: string | null }
): string | null {
  const shell = opts?.shellKind ?? 'powershell'
  if (provider === 'cursor') {
    const safeId = remoteSessionId && /^[0-9a-zA-Z_-]+$/.test(remoteSessionId) ? remoteSessionId : null
    const safeModel = opts?.model && opts.model !== 'auto' && /^[0-9a-zA-Z._:\-\[\],=]+$/.test(opts.model) ? opts.model : null
    const modelArg = safeModel ? ` --model ${safeModel}` : ''
    const resume = safeId ? ` --resume ${safeId}` : ''
    const suffix = `${modelArg}${resume}`
    if (opts?.cursorDir) {
      const dir = opts.cursorDir.replace(/[\\/]+$/, '')
      if (shell === 'powershell') return `& '${dir.replace(/\//g, '\\').replace(/'/g, "''")}\\node.exe' '${dir.replace(/\//g, '\\').replace(/'/g, "''")}\\index.js'${suffix}`
      if (shell === 'cmd') return `"${dir.replace(/\//g, '\\')}\\node.exe" "${dir.replace(/\//g, '\\')}\\index.js"${suffix}`
      const posix = dir.replace(/\\/g, '/')
      return `"${posix}/node.exe" "${posix}/index.js"${suffix}`
    }
    return shell === 'bash' ? `cursor-agent.cmd${suffix}` : `cursor-agent${suffix}`
  }
  if (provider === 'claude') return 'claude'
  if (provider === 'codex') return 'codex'
  return null
}

/** 解析 `cursor-agent --list-models` 输出（清理 ANSI 转义与零宽字符） */
export function parseCursorModelsOutput(output: string): AgentModelOption[] {
  const seen = new Set<string>()
  const models: AgentModelOption[] = []
  const cleaned = output.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/[\u200B-\u200D\uFEFF]/g, '')
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || /^Available models\b/i.test(line) || /^Tip:/i.test(line)) continue
    const match = /^([a-zA-Z0-9._:\-\[\],=]+)\s+-\s+(.+)$/.exec(line)
    if (!match) continue
    const id = match[1].trim()
    const label = match[2].trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push({ id, label, ...(id === 'auto' ? { isDefault: true } : {}) })
  }
  return models
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (part && typeof part === 'object' && 'type' in part && (part as { type?: unknown }).type === 'text') {
        const text = (part as { text?: unknown }).text
        return typeof text === 'string' ? text : ''
      }
      return ''
    })
    .join('')
}

function parseToolCall(raw: Record<string, unknown>): ParsedAgentDelta | null {
  const subtype = typeof raw.subtype === 'string' ? raw.subtype : ''
  const callId = typeof raw.call_id === 'string' ? raw.call_id : typeof raw.id === 'string' ? raw.id : 'tool'
  const toolObj = raw.tool_call && typeof raw.tool_call === 'object' ? (raw.tool_call as Record<string, unknown>) : null
  if (!toolObj) return null
  const name = Object.keys(toolObj)[0] ?? 'tool'
  const payload = toolObj[name]
  let summary: string | undefined
  if (payload && typeof payload === 'object') {
    const args = (payload as { args?: Record<string, unknown> }).args
    if (args) {
      const candidate = args.path ?? args.command ?? args.pattern ?? args.query ?? args.target_file
      if (typeof candidate === 'string') summary = candidate
    }
  }
  const status: AgentToolCall['status'] =
    subtype === 'completed'
      ? (payload && typeof payload === 'object' && (payload as { result?: { error?: unknown } }).result?.error ? 'error' : 'ok')
      : 'running'
  return { kind: 'tool_call', tool: { id: callId, name, ...(summary ? { summary } : {}), status } }
}

/**
 * 解析 `cursor-agent -p --output-format stream-json --stream-partial-output` 的单行 NDJSON。
 * 实测说明：流式增量 assistant 事件带 timestamp_ms，收尾汇总的完整 assistant 事件不带 timestamp_ms。
 */
export function parseCursorStreamLine(line: string): ParsedAgentDelta | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    return null
  }
  const type = raw.type
  if (type === 'system' && raw.subtype === 'init') {
    const model = typeof raw.model === 'string' ? raw.model : undefined
    const remoteSessionId = typeof raw.session_id === 'string' ? raw.session_id : undefined
    if (!model && !remoteSessionId) return null
    return { kind: 'meta', ...(model ? { model } : {}), ...(remoteSessionId ? { remoteSessionId } : {}) }
  }
  if (type === 'thinking' && raw.subtype === 'delta' && typeof raw.text === 'string' && raw.text.length > 0) {
    return { kind: 'thinking_delta', text: raw.text }
  }
  if (type === 'assistant') {
    const message = raw.message && typeof raw.message === 'object' ? (raw.message as { content?: unknown }) : null
    const text = extractText(message?.content)
    if (!text) return null
    const hasTimestamp = typeof raw.timestamp_ms === 'number'
    return hasTimestamp ? { kind: 'message_delta', text } : { kind: 'message_replace', text }
  }
  if (type === 'tool_call') return parseToolCall(raw)
  if (type === 'result') {
    const isError = Boolean(raw.is_error)
    const text = typeof raw.result === 'string' ? raw.result : ''
    return { kind: 'result', ok: !isError, text }
  }
  return null
}

/** 通用未接入适配器，确保界面能清楚提示能力状态 */
export class UnavailableAgentAdapter implements AgentAdapter {
  constructor(
    readonly id: AgentProvider,
    readonly label: string,
    private readonly reason: string
  ) {}

  async runTurn(): Promise<void> {
    throw new Error(this.reason)
  }

  async cancel(): Promise<void> {
    // no-op
  }

  async disposeAll(): Promise<void> {
    // no-op
  }
}