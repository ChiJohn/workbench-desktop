import { useEffect, useRef, useState } from 'react'
import type { AssistantClientAction, AssistantContext, AssistantMessage, AssistantMode, AssistantPending, AssistantSession, AssistantThreadSummary, ReportWriter } from '../../../shared/types'
import { DEFAULT_ASSISTANT_HOTKEY, acceleratorLabel } from '../../../shared/accelerator'
import { assistantView } from '../../../shared/workspaceNav'
import { api, unwrap } from '../api'
import { usePrefs, useRegistry, useSavePrefs } from '../queries'
import { useReport } from '../stores/report'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { WRITER_OPTIONS } from './ReportsPage'
import { useFabDrag } from '../useFabDrag'

const MODES: { value: AssistantMode; label: string }[] = [
  { value: 'ask', label: '问答' },
  { value: 'act', label: '操作' }
]

function threadTime(updatedAt: number): string {
  const date = new Date(updatedAt)
  const hours = `${date.getHours()}`.padStart(2, '0')
  const minutes = `${date.getMinutes()}`.padStart(2, '0')
  const clock = `${hours}:${minutes}`
  if (date.toDateString() === new Date().toDateString()) return clock
  return `${date.getMonth() + 1}/${date.getDate()} ${clock}`
}

function applyAction(action: AssistantClientAction | null): void {
  if (!action) return
  if (action.type === 'dispatch') {
    useUi.getState().openWorkspace('tasks')
    useUi.getState().setTaskKey(action.tapdKey)
    useUi.getState().setDispatchDraft({ tapdKey: action.tapdKey, title: action.title })
    return
  }
  if (action.type === 'report') {
    useReport.getState().open(action.kind)
    useUi.getState().openWorkspace('reports')
    useUi.getState().setReportDraft({ kind: action.kind, notes: action.notes })
    return
  }
  useUi.getState().openProjectEditor({ mode: 'add', name: action.name, repoPath: action.repoPath })
}

export function AssistantDock() {
  const prefs = usePrefs()
  const registry = useRegistry()
  const save = useSavePrefs()
  const projectId = useUi((s) => s.projectId)
  const workspace = useUi((s) => s.workspace)
  const openedWorkspaces = useUi((s) => s.openedWorkspaces)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const taskKey = useUi((s) => s.taskKey)
  const issueId = useUi((s) => s.issueId)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [pending, setPending] = useState<AssistantPending | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const inflight = useRef(false)
  const [focusTick, setFocusTick] = useState(0)
  const [threads, setThreads] = useState<AssistantThreadSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  const writer = prefs.data?.assistant?.writer ?? 'cursor'
  const mode = prefs.data?.assistant?.mode ?? 'ask'

  useEffect(() => api.on.assistantProgress(setProgress), [])
  useEffect(
    () =>
      api.on.assistantOpen(() => {
        setOpen(true)
        setFocusTick((tick) => tick + 1)
      }),
    []
  )
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
  }, [open, focusTick])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return
      if (document.querySelector('.modal-mask')) return
      const ui = useUi.getState()
      if (ui.commandOpen || ui.settingsOpen) return
      event.preventDefault()
      event.stopPropagation()
      if (historyOpen) {
        setHistoryOpen(false)
        return
      }
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, historyOpen])
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [messages, pending, progress, open])

  const context = (): AssistantContext => {
    const project = projectId ? registry.data?.projects.find((item) => item.id === projectId) : undefined
    return {
      view: assistantView({ projectId, workspace, openedWorkspaces, settingsOpen }),
      projectId: project?.id ?? null,
      projectName: project?.name ?? null,
      taskKey,
      issueId
    }
  }

  const accept = (session: AssistantSession) => {
    setMessages(session.messages)
    setPending(session.pending)
    setThreads(session.threads)
    setActiveId(session.activeId)
    applyAction(session.clientAction)
    setProgress('')
  }

  useEffect(() => {
    void unwrap(api.assistant.session())
      .then((session) => {
        if (!inflight.current) accept(session)
      })
      .catch(() => undefined)
  }, [])

  const send = async () => {
    const text = draft.trim()
    if (!text || busy || pending) return
    setDraft('')
    setMessages((prev) => [...prev, { role: 'user', text }])
    setBusy(true)
    inflight.current = true
    setProgress('正在发送…')
    try {
      accept(await unwrap(api.assistant.send(text, context())))
    } catch (error) {
      setMessages((prev) => prev.slice(0, -1))
      setDraft(text)
      toast.error(error, '助手没有答上来')
      setProgress('')
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (!pending || busy) return
    setBusy(true)
    inflight.current = true
    setProgress('正在执行…')
    try {
      accept(await unwrap(api.assistant.confirm()))
    } catch (error) {
      toast.error(error, '操作没有完成')
      setProgress('')
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  const stop = async () => {
    try {
      const turn = await unwrap(api.assistant.cancel())
      if (!inflight.current) accept(turn)
    } catch (error) {
      toast.error(error, '停止失败')
    }
  }

  const chooseThread = async (id: string | null) => {
    if (busy || id === activeId) {
      setHistoryOpen(false)
      return
    }
    try {
      accept(await unwrap(api.assistant.openThread(id)))
      setHistoryOpen(false)
      setFocusTick((tick) => tick + 1)
    } catch (error) {
      toast.error(error, '切换对话失败')
    }
  }

  const removeThread = async (id: string) => {
    const title = threads.find((thread) => thread.id === id)?.title ?? '这条对话'
    if (!window.confirm(`删除「${title}」？`)) return
    try {
      accept(await unwrap(api.assistant.removeThread(id)))
    } catch (error) {
      toast.error(error, '删除对话失败')
    }
  }

  const setWriter = (value: ReportWriter) => save.mutate({ assistant: { writer: value } })
  const setMode = (value: AssistantMode) => save.mutate({ assistant: { mode: value } })
  const drag = useFabDrag('wb.fab.assistant', open)
  const hotkey = prefs.data?.assistantHotkey
  const hotkeyLabel = hotkey === '' ? '' : acceleratorLabel(hotkey || DEFAULT_ASSISTANT_HOTKEY)

  return (
    <>
      <button
        ref={drag.fabRef}
        className={`assistant-fab${drag.dragging ? ' dragging' : ''}`}
        style={drag.fabStyle}
        title={hotkeyLabel ? `助手（${hotkeyLabel}），按住可拖动` : '助手，按住可拖动'}
        onPointerDown={drag.onPointerDown}
        onClick={(event) => {
          drag.onClick(event)
          if (!event.defaultPrevented) setOpen(!open)
        }}
      >
        AI
      </button>
      {open && (
        <section ref={drag.setPanel} className="assistant-panel" style={drag.panelStyle}>
          <div className="assistant-head">
            <strong>助手</strong>
            <select value={writer} disabled={busy || save.isPending} onChange={(e) => setWriter(e.target.value as ReportWriter)}>
              {WRITER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select value={mode} disabled={busy || save.isPending} onChange={(e) => setMode(e.target.value as AssistantMode)}>
              {MODES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="spacer" />
            <button className={`icon-btn${historyOpen ? ' active' : ''}`} title="历史对话" onClick={() => setHistoryOpen((value) => !value)}>
              历史
            </button>
            <button
              className="icon-btn"
              title="关闭"
              onClick={() => {
                setHistoryOpen(false)
                setOpen(false)
              }}
            >
              ×
            </button>
          </div>
          {historyOpen && (
            <div className="assistant-history">
              <button type="button" className={`assistant-history-item${!activeId ? ' active' : ''}`} disabled={busy || !activeId} onClick={() => void chooseThread(null)}>
                <span className="assistant-history-title">新对话</span>
              </button>
              {threads.length === 0 && <p className="hint">还没有历史对话</p>}
              {threads.map((thread) => (
                <div key={thread.id} className={`assistant-history-row${thread.id === activeId ? ' active' : ''}`}>
                  <button type="button" className="assistant-history-item" disabled={busy} onClick={() => void chooseThread(thread.id)}>
                    <span className="assistant-history-title">{thread.title}</span>
                    <span className="assistant-history-time">{threadTime(thread.updatedAt)}</span>
                  </button>
                  <button type="button" className="icon-btn" title="删除" disabled={busy} onClick={() => void removeThread(thread.id)}>
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="assistant-log" ref={logRef}>
            {messages.length === 0 && (
              <p className="hint">可以问项目状态、待办和笔记。操作模式可以代为打开项目、拉取代码、运行脚本，执行前会先确认。</p>
            )}
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`assistant-msg ${message.role}`}>
                {message.text}
              </div>
            ))}
            {pending && (
              <div className="assistant-confirm">
                <div className="assistant-confirm-title">{pending.label}</div>
                <p>{pending.summary}</p>
                <div className="button-row">
                  <button className="btn btn-primary btn-small" disabled={busy} onClick={() => void confirm()}>
                    确认
                  </button>
                  <button className="btn btn-small" disabled={busy} onClick={() => void stop()}>
                    取消
                  </button>
                </div>
              </div>
            )}
            {progress && <p className="hint assistant-progress">{progress}</p>}
          </div>
          <div className="assistant-compose">
            <textarea
              ref={inputRef}
              rows={2}
              value={draft}
              placeholder={pending ? '先确认或取消上一步' : '问一句，Enter 发送'}
              disabled={Boolean(pending)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send()
                }
              }}
            />
            {busy ? (
              <button className="btn btn-small" onClick={() => void stop()}>
                停止
              </button>
            ) : (
              <button className="btn btn-primary btn-small" disabled={!draft.trim() || Boolean(pending)} onClick={() => void send()}>
                发送
              </button>
            )}
          </div>
        </section>
      )}
    </>
  )
}
