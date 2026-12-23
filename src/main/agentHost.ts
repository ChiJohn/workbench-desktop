import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { CursorStreamAdapter } from '../core/agent/cursorAdapter'
import { UnavailableAgentAdapter, type AgentAdapter } from '../core/agent/protocol'
import { resolveRepoPath } from '../core/git/worktrees'
import { AppError } from '../core/result'
import type {
  AgentChatEvent,
  AgentChatMessage,
  AgentChatMode,
  AgentChatSession,
  AgentModelOption,
  AgentProvider,
  AgentProviderInfo
} from '../shared/types'
import type { Services } from './services'

const MAX_SESSIONS = 12

/**
 * 按工作树管理 Agent Chat Tab 会话。
 * 事件：`event` (AgentChatEvent)
 */
export class AgentChatHost extends EventEmitter {
  private readonly sessions = new Map<string, AgentChatSession>()
  private readonly cursor: CursorStreamAdapter
  private readonly adapters: Record<AgentProvider, AgentAdapter>

  constructor(private readonly services: Services) {
    super()
    this.cursor = new CursorStreamAdapter(() => this.services.prefs.get().report?.cursorAgentPath)
    this.adapters = {
      cursor: this.cursor,
      acp: new UnavailableAgentAdapter('acp', 'ACP (stdio)', '标准 ACP 传输协议接口已预留，本机暂未配置原生 ACP CLI；可先使用 cursor-agent 或终端打开'),
      claude: new UnavailableAgentAdapter('claude', 'Claude', '暂未接入 Claude stream-json 对话（当前可点「在终端打开」启动 claude CLI）'),
      codex: new UnavailableAgentAdapter('codex', 'Codex', '暂未接入 Codex app-server 对话（当前可点「在终端打开」启动 codex CLI）')
    }
  }

  providers(): AgentProviderInfo[] {
    const cursorDir = this.cursor.resolveDir()
    const cursorReady = Boolean(cursorDir)
    return [
      {
        id: 'cursor',
        label: 'cursor-agent',
        chatReady: cursorReady,
        terminalReady: cursorReady,
        ...(cursorDir ? { installDir: cursorDir } : {}),
        ...(cursorReady ? {} : { reason: '未检测到 cursor-agent 安装目录' })
      },
      {
        id: 'acp',
        label: 'ACP (stdio)',
        chatReady: false,
        terminalReady: false,
        reason: '协议位已预留，等待原生 ACP CLI 配置'
      },
      {
        id: 'claude',
        label: 'Claude',
        chatReady: false,
        terminalReady: true,
        reason: '点击「在终端打开」可启动 claude CLI'
      },
      {
        id: 'codex',
        label: 'Codex',
        chatReady: false,
        terminalReady: true,
        reason: '点击「在终端打开」可启动 codex CLI'
      }
    ]
  }

  async open(projectId: string, provider: AgentProvider = 'cursor', mode: AgentChatMode = 'agent'): Promise<AgentChatSession> {
    const project = await this.services.registry.require(projectId)
    const cwd = await resolveRepoPath(this.services.git, project.repoPath, this.services.prefs.get().repos[projectId]?.worktreePath)
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].find((s) => s.status !== 'running')
      if (oldest) this.sessions.delete(oldest.id)
    }
    const session: AgentChatSession = {
      id: randomUUID(),
      projectId,
      cwd,
      provider,
      mode,
      selectedModel: null,
      model: null,
      remoteSessionId: null,
      status: 'idle',
      error: null,
      messages: [],
      createdAt: Date.now()
    }
    this.sessions.set(session.id, session)
    const snapshot = structuredClone(session)
    this.emitEvent({ type: 'session', session: snapshot })
    return snapshot
  }

  list(): AgentChatSession[] {
    return [...this.sessions.values()].map((s) => structuredClone(s))
  }

  get(sessionId: string): AgentChatSession | null {
    const session = this.sessions.get(sessionId)
    return session ? structuredClone(session) : null
  }

  setMode(sessionId: string, mode: AgentChatMode): AgentChatSession {
    const session = this.requireSession(sessionId)
    if (session.status === 'running') throw new AppError('AGENT_BUSY', '生成中不能切换模式')
    session.mode = mode
    const snapshot = structuredClone(session)
    this.emitEvent({ type: 'session', session: snapshot })
    return snapshot
  }

  setModel(sessionId: string, model: string | null): AgentChatSession {
    const session = this.requireSession(sessionId)
    if (session.status === 'running') throw new AppError('AGENT_BUSY', '生成中不能切换模型')
    const cleaned = model?.trim() || null
    session.selectedModel = cleaned === 'auto' ? null : cleaned
    const snapshot = structuredClone(session)
    this.emitEvent({ type: 'session', session: snapshot })
    return snapshot
  }

  async listModels(provider: AgentProvider = 'cursor', force = false): Promise<AgentModelOption[]> {
    if (provider === 'cursor') return this.cursor.listModels(force)
    return []
  }

  async send(sessionId: string, rawText: string): Promise<AgentChatSession> {
    const session = this.requireSession(sessionId)
    const text = rawText.trim()
    if (!text) throw new AppError('AGENT_EMPTY', '请输入消息内容')
    if (session.status === 'running') throw new AppError('AGENT_BUSY', '上一条消息仍在生成中')

    const adapter = this.adapters[session.provider]
    const userMsg: AgentChatMessage = {
      id: randomUUID(),
      role: 'user',
      text,
      timestamp: Date.now()
    }
    const assistantMsg: AgentChatMessage = {
      id: randomUUID(),
      role: 'assistant',
      text: '',
      timestamp: Date.now(),
      streaming: true
    }
    session.messages.push(userMsg, assistantMsg)
    session.status = 'running'
    session.error = null
    this.emitEvent({ type: 'session', session: structuredClone(session) })

    void adapter
      .runTurn({
        sessionId: session.id,
        messageId: assistantMsg.id,
        cwd: session.cwd,
        mode: session.mode,
        selectedModel: session.selectedModel,
        remoteSessionId: session.remoteSessionId,
        prompt: text,
        emit: (delta) => {
          if (delta.kind === 'meta') {
            if (delta.model) session.model = delta.model
            if (delta.remoteSessionId) session.remoteSessionId = delta.remoteSessionId
            this.emitEvent({
              type: 'meta',
              sessionId: session.id,
              ...(delta.model ? { model: delta.model } : {}),
              ...(delta.remoteSessionId ? { remoteSessionId: delta.remoteSessionId } : {})
            })
            return
          }
          if (delta.kind === 'thinking_delta') {
            assistantMsg.thinking = (assistantMsg.thinking ?? '') + delta.text
            this.emitEvent({ type: 'thinking_delta', sessionId: session.id, messageId: assistantMsg.id, text: delta.text })
            return
          }
          if (delta.kind === 'message_delta') {
            assistantMsg.text += delta.text
            this.emitEvent({ type: 'message_delta', sessionId: session.id, messageId: assistantMsg.id, text: delta.text })
            return
          }
          if (delta.kind === 'message_replace') {
            if (!assistantMsg.text || delta.text.length >= assistantMsg.text.length) {
              assistantMsg.text = delta.text
            }
            this.emitEvent({ type: 'message_replace', sessionId: session.id, messageId: assistantMsg.id, text: assistantMsg.text })
            return
          }
          if (delta.kind === 'tool_call') {
            const tools = assistantMsg.toolCalls ? [...assistantMsg.toolCalls] : []
            const idx = tools.findIndex((t) => t.id === delta.tool.id)
            if (idx >= 0) tools[idx] = { ...tools[idx], ...delta.tool }
            else tools.push(delta.tool)
            assistantMsg.toolCalls = tools
            this.emitEvent({ type: 'tool_call', sessionId: session.id, messageId: assistantMsg.id, tool: delta.tool })
          }
        }
      })
      .then(() => {
        assistantMsg.streaming = false
        session.status = 'idle'
        this.emitEvent({ type: 'turn_done', sessionId: session.id, messageId: assistantMsg.id })
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        assistantMsg.streaming = false
        session.status = 'error'
        session.error = message
        this.emitEvent({ type: 'error', sessionId: session.id, messageId: assistantMsg.id, message })
      })

    return structuredClone(session)
  }

  async cancel(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return
    await this.adapters[session.provider].cancel(sessionId)
  }

  async close(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return
    await this.adapters[session.provider].cancel(sessionId)
    this.sessions.delete(sessionId)
    this.emitEvent({ type: 'closed', sessionId })
  }

  async disposeAll(): Promise<void> {
    await Promise.all(Object.values(this.adapters).map((a) => a.disposeAll().catch(() => undefined)))
  }

  private requireSession(id: string): AgentChatSession {
    const session = this.sessions.get(id)
    if (!session) throw new AppError('AGENT_SESSION_NOT_FOUND', '对话会话已关闭或不存在')
    return session
  }

  private emitEvent(event: AgentChatEvent): void {
    this.emit('event', event)
  }
}