import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AgentChatMessage, AgentChatMode, AgentModelOption, AgentProvider } from '../../../shared/types'
import { api, unwrap } from '../api'
import { openAgentChat, openAgentInTerminal } from '../openChat'
import { useAgentChats } from '../stores/agentChats'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { SimpleMarkdown } from './ProjectFilesPanel'

interface Props {
  chatId: string
  projectId: string
  active: boolean
}

const TOOL_STATUS_ICON = {
  running: '◌',
  ok: '✓',
  error: '✕'
} as const

const QUICK_PROMPTS = [
  '总结当前仓库结构和关键入口',
  '检查当前 git diff 有没有潜在问题',
  '梳理最近的提交改动'
]

const AUTO_MODEL_OPTION: AgentModelOption = { id: 'auto', label: 'Auto（默认）', isDefault: true }
const MAX_VISIBLE_MODELS = 80

function activitySummary(msg: AgentChatMessage): string {
  const parts: string[] = []
  const toolCount = msg.toolCalls?.length ?? 0
  const runningTool = msg.toolCalls?.find((t) => t.status === 'running')
  if (runningTool) {
    parts.push(`正在调用 ${runningTool.name}`)
  } else if (toolCount > 0) {
    parts.push(`${toolCount} 个工具调用`)
  }
  if (msg.thinking) {
    parts.unshift(msg.streaming && !msg.text ? '思考中…' : '思考过程')
  }
  return parts.join(' · ') || (msg.streaming ? '处理中…' : '')
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch (error) {
    toast.error(error, `复制${label}失败`)
  }
}

export function ChatTabView({ chatId, projectId, active }: Props) {
  const queryClient = useQueryClient()
  const session = useAgentChats((s) => s.sessions[chatId])
  const providersQuery = useQuery({
    queryKey: ['agentProviders'],
    queryFn: () => unwrap(api.agent.providers()),
    staleTime: 30_000
  })
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [activityOpen, setActivityOpen] = useState<Record<string, boolean>>({})
  const [nearBottom, setNearBottom] = useState(true)
  const [modelOpen, setModelOpen] = useState(false)
  const [modelQuery, setModelQuery] = useState('')
  const [modelActiveIdx, setModelActiveIdx] = useState(0)
  const [modelRefreshing, setModelRefreshing] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const modelWrapRef = useRef<HTMLDivElement>(null)
  const modelSearchRef = useRef<HTMLInputElement>(null)

  const modelsQuery = useQuery({
    queryKey: ['agentModels', session?.provider ?? 'cursor'],
    queryFn: () => unwrap(api.agent.models(session?.provider ?? 'cursor')),
    enabled: Boolean(modelOpen && session?.provider === 'cursor'),
    staleTime: 10 * 60_000,
    retry: false
  })

  useEffect(() => {
    if (!modelOpen) return
    setModelQuery('')
    setModelActiveIdx(0)
    const timer = window.setTimeout(() => modelSearchRef.current?.focus(), 0)
    const onPointerDown = (event: MouseEvent) => {
      if (modelWrapRef.current && !modelWrapRef.current.contains(event.target as Node)) {
        setModelOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [modelOpen])

  const allModels = useMemo(() => {
    const raw = modelsQuery.data ?? []
    const withoutAuto = raw.filter((m) => m.id !== 'auto')
    return [AUTO_MODEL_OPTION, ...withoutAuto]
  }, [modelsQuery.data])

  const trimmedModelQuery = modelQuery.trim()
  const filteredModels = useMemo(() => {
    if (!trimmedModelQuery) return allModels
    const q = trimmedModelQuery.toLowerCase()
    return allModels.filter(
      (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)
    )
  }, [allModels, trimmedModelQuery])

  const hasExactModelMatch = useMemo(() => {
    if (!trimmedModelQuery) return true
    const q = trimmedModelQuery.toLowerCase()
    return allModels.some((m) => m.id.toLowerCase() === q)
  }, [allModels, trimmedModelQuery])

  const pickerItems = useMemo(() => {
    const base = filteredModels.slice(0, MAX_VISIBLE_MODELS).map((option) => ({
      key: option.id,
      id: option.id,
      label: option.label,
      custom: false
    }))
    if (trimmedModelQuery && !hasExactModelMatch) {
      base.unshift({
        key: `__custom__:${trimmedModelQuery}`,
        id: trimmedModelQuery,
        label: `使用自定义模型`,
        custom: true
      })
    }
    return base
  }, [filteredModels, trimmedModelQuery, hasExactModelMatch])

  useEffect(() => {
    if (session) return
    void unwrap(api.agent.get(chatId))
      .then((found) => {
        if (found) useAgentChats.getState().upsert(found)
      })
      .catch(() => undefined)
  }, [chatId, session])

  useEffect(() => {
    if (active) inputRef.current?.focus()
  }, [active])

  // Auto-resize composer textarea like Orca NativeChatComposer
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`
  }, [draft])

  const lastMessage = session?.messages.at(-1)
  useEffect(() => {
    if (!nearBottom) return
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [nearBottom, session?.messages.length, lastMessage?.text, lastMessage?.thinking, lastMessage?.toolCalls?.length])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight
    setNearBottom(gap < 72)
  }

  const jumpToLatest = () => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setNearBottom(true)
  }

  if (!session) {
    return (
      <div className="chat-shell chat-shell-empty">
        <p className="hint">该对话会话已结束。</p>
        <button type="button" className="btn btn-primary btn-small" onClick={() => void openAgentChat(projectId, 'cursor')}>
          新建对话
        </button>
      </div>
    )
  }

  const providers = providersQuery.data ?? []
  const providerInfo = providers.find((p) => p.id === session.provider)
  const providerReady = providerInfo ? providerInfo.chatReady : session.provider === 'cursor'
  const running = session.status === 'running'
  const canSend = Boolean(draft.trim()) && !running && !sending && providerReady

  const sendText = async (raw: string) => {
    const text = raw.trim()
    if (!text || running || sending || !providerReady) return
    setSending(true)
    setDraft('')
    setNearBottom(true)
    try {
      await unwrap(api.agent.send(session.id, text))
    } catch (error) {
      setDraft(text)
      toast.error(error, '发送失败')
    } finally {
      setSending(false)
    }
  }

  const retryLast = () => {
    const lastUser = [...session.messages].reverse().find((m) => m.role === 'user')
    if (lastUser) void sendText(lastUser.text)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void sendText(draft)
    }
  }

  const changeMode = async (mode: AgentChatMode) => {
    if (mode === session.mode || running) return
    try {
      await unwrap(api.agent.setMode(session.id, mode))
    } catch (error) {
      toast.error(error, '切换模式失败')
    }
  }

  const selectModel = async (modelId: string) => {
    const normalized = modelId.trim() === 'auto' ? null : modelId.trim() || null
    setModelOpen(false)
    if (normalized === session.selectedModel || running) return
    try {
      await unwrap(api.agent.setModel(session.id, normalized))
    } catch (error) {
      toast.error(error, '切换模型失败')
    }
  }

  const refreshModels = async () => {
    if (modelRefreshing || session.provider !== 'cursor') return
    setModelRefreshing(true)
    try {
      const fresh = await unwrap(api.agent.models(session.provider, true))
      queryClient.setQueryData(['agentModels', session.provider], fresh)
      if (fresh.length === 0) toast.failure('未获取到模型列表', '可直接在搜索框输入模型 ID 回车使用')
    } catch (error) {
      toast.error(error, '刷新模型列表失败')
    } finally {
      setModelRefreshing(false)
    }
  }

  const onModelSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setModelOpen(false)
      inputRef.current?.focus()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (pickerItems.length > 0) setModelActiveIdx((i) => (i + 1) % pickerItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (pickerItems.length > 0) setModelActiveIdx((i) => (i - 1 + pickerItems.length) % pickerItems.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = pickerItems[modelActiveIdx] ?? pickerItems[0]
      if (item) {
        void selectModel(item.id)
      } else if (trimmedModelQuery) {
        void selectModel(trimmedModelQuery)
      }
    }
  }

  const selectedModelId = session.selectedModel ?? 'auto'
  const selectedModelLabel = (() => {
    if (!session.selectedModel) return 'Auto'
    const matched = allModels.find((m) => m.id === session.selectedModel)
    return matched ? matched.label : session.selectedModel
  })()

  const switchProvider = async (next: AgentProvider) => {
    if (next === session.provider) return
    if (next !== 'cursor') {
      const info = providers.find((p) => p.id === next)
      if (info?.terminalReady) {
        if (window.confirm(`${info.label} 暂未接入内嵌流式对话。\n是否直接在终端 Tab 中启动 ${info.label}？`)) {
          void openAgentInTerminal(projectId, next)
        }
      } else {
        toast.failure(info?.label ?? next, info?.reason ?? '该适配器尚未接入')
      }
      return
    }
    useUi.getState().closeTab(`chat:${session.id}`)
    await openAgentChat(projectId, next)
  }

  const leafCwd = session.cwd.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? session.cwd
  const shortSession = session.remoteSessionId ? session.remoteSessionId.slice(0, 6) : null

  return (
    <div className="chat-shell" data-native-chat-root>
      {/* 极简顶部状态栏（Agent/模式已下沉至底部浮动输入卡，对齐 Orca） */}
      <div className="chat-head">
        <span className={`chat-status-dot${running ? ' running' : session.status === 'error' ? ' error' : ''}`} />
        <span className="chat-head-cwd mono ellipsis" title={session.cwd}>{leafCwd}</span>
        {session.model && <span className="chat-head-chip mono">{session.model}</span>}
        {shortSession && (
          <span className="chat-head-chip mono" title={`Session ID: ${session.remoteSessionId}`}>
            #{shortSession}
          </span>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small btn-ghost"
          title={session.remoteSessionId ? '在终端 Tab 中继续该会话' : '在终端 Tab 中打开交互式 CLI'}
          onClick={() => void openAgentInTerminal(projectId, session.provider, session.remoteSessionId, session.selectedModel)}
        >
          在终端打开
        </button>
        <button
          type="button"
          className="btn btn-small btn-ghost"
          disabled={running}
          onClick={() => void openAgentChat(projectId, session.provider, undefined, session.mode)}
        >
          新对话
        </button>
      </div>

      {/* 中央阅读泳道 + 底部渐隐遮罩 */}
      <div className="chat-scroll" data-native-chat-scroll ref={scrollRef} onScroll={onScroll}>
        <div className="chat-lane">
          {session.messages.length === 0 ? (
            <div className="chat-welcome">
              <div className="chat-welcome-mark" aria-hidden="true">✦</div>
              <h2 className="chat-welcome-title">{leafCwd}</h2>
              <p className="hint chat-welcome-sub">
                工作树 Agent 对话 · <code>{session.provider}</code>
                {' · '}
                {session.mode === 'agent' ? 'Agent（可读写执行）' : 'Ask（只读问答）'}
              </p>
              <div className="chat-quick-prompts">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chat-quick-pill"
                    disabled={!providerReady || running}
                    onClick={() => void sendText(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <p className="hint chat-welcome-foot">
                已预留标准 ACP stdio 协议接口；随时可在右下角或右上角一键转到终端 CLI。
              </p>
            </div>
          ) : (
            session.messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="chat-turn chat-turn-user">
                    <div className="chat-user-bubble">{msg.text}</div>
                    <div className="chat-turn-actions">
                      <button
                        type="button"
                        className="chat-action-btn"
                        title="复制"
                        onClick={() => void copyText(msg.text, '消息')}
                      >
                        复制
                      </button>
                    </div>
                  </div>
                )
              }

              const hasActivity = Boolean(msg.thinking || (msg.toolCalls && msg.toolCalls.length > 0))
              const expanded = Boolean(activityOpen[msg.id])
              const summary = activitySummary(msg)

              return (
                <div key={msg.id} className="chat-turn chat-turn-assistant">
                  {hasActivity && (
                    <div className={`chat-activity${expanded ? ' open' : ''}`} data-native-chat-turn-activity>
                      <button
                        type="button"
                        className="chat-activity-toggle"
                        onClick={() => setActivityOpen((prev) => ({ ...prev, [msg.id]: !expanded }))}
                      >
                        <span className="chat-activity-caret">{expanded ? '▾' : '▸'}</span>
                        <span className={`chat-activity-label${msg.streaming && !msg.text ? ' pulsing' : ''}`}>
                          {summary}
                        </span>
                      </button>
                      {expanded && (
                        <div className="chat-activity-body">
                          {msg.toolCalls && msg.toolCalls.length > 0 && (
                            <div className="chat-tool-timeline">
                              {msg.toolCalls.map((tool) => (
                                <div key={tool.id} className={`chat-tool-row ${tool.status}`}>
                                  <span className="chat-tool-icon">{TOOL_STATUS_ICON[tool.status]}</span>
                                  <span className="chat-tool-name mono">{tool.name}</span>
                                  {tool.summary && (
                                    <span className="chat-tool-summary mono ellipsis" title={tool.summary}>
                                      {tool.summary}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {msg.thinking && (
                            <pre className="chat-thinking-pre">{msg.thinking}</pre>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {msg.text ? (
                    <div className="chat-prose">
                      <SimpleMarkdown text={msg.text} />
                      {msg.streaming && <span className="chat-cursor" aria-hidden="true" />}
                    </div>
                  ) : msg.streaming ? (
                    <div className="chat-pending hint">
                      <span className="chat-pulse-dot" />
                      <span>{hasActivity ? '生成回答中…' : '思考中…'}</span>
                    </div>
                  ) : null}

                  {!msg.streaming && msg.text && (
                    <div className="chat-turn-actions">
                      <button
                        type="button"
                        className="chat-action-btn"
                        title="复制回答"
                        onClick={() => void copyText(msg.text, '回答')}
                      >
                        复制
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* 浮动输入卡（居中对齐阅读泳道，参考 Orca NativeChatComposer） */}
      <div className="chat-dock">
        <div className="chat-lane chat-dock-inner">
          {!nearBottom && session.messages.length > 0 && (
            <button type="button" className="chat-jump-latest" data-native-chat-jump-latest onClick={jumpToLatest}>
              ↓ 最新
            </button>
          )}

          {session.error && (
            <div className="chat-composer-tray error">
              <span className="ellipsis" title={session.error}>{session.error}</span>
              <button type="button" className="chat-tray-btn" disabled={running} onClick={retryLast}>
                重试
              </button>
            </div>
          )}

          <div className="chat-composer-card">
            <textarea
              ref={inputRef}
              className="chat-composer-input"
              rows={1}
              value={draft}
              disabled={running || sending}
              placeholder={
                providerInfo && !providerInfo.chatReady
                  ? (providerInfo.reason ?? '当前适配器暂不可用')
                  : '向工作树 Agent 提问或派活…（Enter 发送，Shift+Enter 换行）'
              }
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <div className="chat-composer-bar">
              <div className="chat-composer-controls">
                <select
                  className="chat-chip-select"
                  value={session.provider}
                  disabled={running}
                  title="切换 Agent（已预留标准 ACP stdio 接口）"
                  onChange={(e) => void switchProvider(e.target.value as AgentProvider)}
                >
                  {(providers.length
                    ? providers
                    : [{ id: 'cursor' as const, label: 'cursor-agent', chatReady: true, terminalReady: true }]
                  ).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}{p.chatReady ? '' : p.terminalReady ? '（终端）' : '（未接入）'}
                    </option>
                  ))}
                </select>

                {session.provider === 'cursor' && (
                  <>
                    <div className="chat-model-wrap" ref={modelWrapRef}>
                      <button
                        type="button"
                        className={`chat-model-trigger${modelOpen ? ' open' : ''}`}
                        disabled={running || !providerReady}
                        title={
                          session.selectedModel
                            ? `当前选择模型：${session.selectedModel}`
                            : session.model
                              ? `自动选择（上次实际模型：${session.model}）`
                              : '切换模型（默认 Auto）'
                        }
                        aria-haspopup="listbox"
                        aria-expanded={modelOpen}
                        onClick={() => setModelOpen((v) => !v)}
                      >
                        <span className="chat-model-trigger-label ellipsis">{selectedModelLabel}</span>
                        <span className="chat-model-trigger-caret" aria-hidden="true">▾</span>
                      </button>
                      {modelOpen && (
                        <div className="chat-model-popover" role="dialog" aria-label="选择模型">
                          <div className="chat-model-search-row">
                            <input
                              ref={modelSearchRef}
                              type="text"
                              className="chat-model-search"
                              value={modelQuery}
                              placeholder="搜索模型或输入自定义 ID 回车…"
                              onChange={(e) => {
                                setModelQuery(e.target.value)
                                setModelActiveIdx(0)
                              }}
                              onKeyDown={onModelSearchKeyDown}
                            />
                            <button
                              type="button"
                              className="chat-model-refresh"
                              title="刷新模型列表"
                              disabled={modelRefreshing || modelsQuery.isFetching}
                              onClick={() => void refreshModels()}
                            >
                              {modelRefreshing || modelsQuery.isFetching ? '…' : '↻'}
                            </button>
                          </div>

                          <div className="chat-model-list" role="listbox">
                            {pickerItems.map((item, idx) => {
                              const selected = !item.custom && item.id === selectedModelId
                              const activeItem = idx === modelActiveIdx
                              return (
                                <button
                                  key={item.key}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  className={`chat-model-item${selected ? ' selected' : ''}${activeItem ? ' active' : ''}`}
                                  onMouseEnter={() => setModelActiveIdx(idx)}
                                  onClick={() => void selectModel(item.id)}
                                >
                                  <span className="chat-model-item-main">
                                    <span className="chat-model-item-label ellipsis">{item.label}</span>
                                    {item.id !== 'auto' && (
                                      <span className="chat-model-item-id mono ellipsis">{item.id}</span>
                                    )}
                                  </span>
                                  {selected && <span className="chat-model-check">✓</span>}
                                </button>
                              )
                            })}
                          </div>

                          <div className="chat-model-foot hint">
                            {modelsQuery.isFetching || modelRefreshing ? (
                              <span>正在拉取 cursor-agent 模型列表…</span>
                            ) : modelsQuery.isError ? (
                              <span>获取列表失败，可直接输入模型 ID 回车使用</span>
                            ) : filteredModels.length > MAX_VISIBLE_MODELS ? (
                              <span>显示前 {MAX_VISIBLE_MODELS} / {filteredModels.length} 个模型，继续输入以筛选</span>
                            ) : (
                              <span>共 {allModels.length} 个可选模型</span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="chat-mode-seg" role="group" aria-label="对话模式">
                      <button
                        type="button"
                        className={`chat-mode-btn${session.mode === 'agent' ? ' active' : ''}`}
                        disabled={running}
                        onClick={() => void changeMode('agent')}
                      >
                        Agent
                      </button>
                      <button
                        type="button"
                        className={`chat-mode-btn${session.mode === 'ask' ? ' active' : ''}`}
                        disabled={running}
                        onClick={() => void changeMode('ask')}
                      >
                        Ask
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="chat-composer-right">
                <button
                  type="button"
                  className="chat-term-link"
                  title="切换到终端 CLI 继续操作"
                  onClick={() => void openAgentInTerminal(projectId, session.provider, session.remoteSessionId, session.selectedModel)}
                >
                  &gt;_ 终端
                </button>
                {running ? (
                  <button
                    type="button"
                    className="chat-send-btn stop"
                    title="停止生成"
                    aria-label="停止生成"
                    onClick={() => void api.agent.cancel(session.id)}
                  >
                    ■
                  </button>
                ) : (
                  <button
                    type="button"
                    className="chat-send-btn"
                    title="发送（Enter）"
                    aria-label="发送"
                    disabled={!canSend}
                    onClick={() => void sendText(draft)}
                  >
                    ↑
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}