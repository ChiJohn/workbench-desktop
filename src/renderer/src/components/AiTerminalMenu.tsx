import { useEffect, useRef, useState } from 'react'
import { AI_TOOLS, aiLaunchLine, aiTabTitle } from '../../../shared/aiTerminal'
import type { AiSession, AiSessionList, AiTool, ShellOpenOptions } from '../../../shared/types'
import { api, unwrap } from '../api'
import { toast } from '../stores/toast'

const TOOL_KEY = 'wb.aiTool'

function loadTool(): AiTool {
  try {
    const saved = localStorage.getItem(TOOL_KEY)
    if (saved === 'claude' || saved === 'codex' || saved === 'cursor') return saved
  } catch {
    // ignore
  }
  return 'claude'
}

function relativeTime(iso: string): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const minutes = Math.round((Date.now() - then) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} 天前`
  const date = new Date(then)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

export function AiTerminalMenu({
  cwd,
  projectName,
  dropUp,
  ownerWindow = window,
  openShell
}: {
  cwd: string | null
  projectName: string | null
  dropUp: boolean
  ownerWindow?: Window
  openShell: (options: ShellOpenOptions, line: string, sessionId: string | null) => Promise<void>
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [tool, setTool] = useState<AiTool>(loadTool)
  const [list, setList] = useState<AiSessionList | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!menuOpen) return
    let cancelled = false
    setLoading(true)
    unwrap(api.shell.aiSessions(tool, cwd))
      .then((next) => {
        if (!cancelled) setList(next)
      })
      .catch((error) => {
        if (cancelled) return
        setList({ listable: false, sessions: [] })
        toast.error(error, '历史对话没有读出来')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [menuOpen, tool, cwd])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    ownerWindow.addEventListener('pointerdown', onDown)
    return () => ownerWindow.removeEventListener('pointerdown', onDown)
  }, [menuOpen, ownerWindow])

  const launch = async (action: 'new' | 'resume' | 'picker', session?: AiSession) => {
    const line = aiLaunchLine(tool, action, session?.id)
    if (!line) {
      toast.error('这个会话没法恢复')
      return
    }
    setBusy(true)
    setMenuOpen(false)
    try {
      await openShell(
        {
          cwd: session?.cwd ?? cwd ?? undefined,
          title: aiTabTitle(tool, action === 'resume' ? session?.title : projectName),
          ai: { tool, sessionId: action === 'resume' ? session?.id ?? null : null }
        },
        line,
        action === 'resume' ? session?.id ?? null : null
      )
    } catch (error) {
      toast.error(error, 'AI 终端没有打开')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ai-terminal" ref={rootRef}>
      <button
        className="btn btn-small"
        type="button"
        title="在当前目录打开 Claude、Codex 或 cursor-agent"
        disabled={busy}
        onClick={() => setMenuOpen((open) => !open)}
      >
        AI
      </button>
      {menuOpen && (
        <div className={`ai-terminal-pop${dropUp ? '' : ' down'}`}>
          <select
            className="shell-kind-select"
            value={tool}
            title="选择终端 AI"
            onChange={(event) => {
              const next = event.target.value as AiTool
              setTool(next)
              try {
                localStorage.setItem(TOOL_KEY, next)
              } catch {
                // ignore
              }
            }}
          >
            {AI_TOOLS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <button className="btn btn-small" type="button" onClick={() => void launch('new')}>
            新对话
          </button>
          {loading && <p className="hint">正在读取历史</p>}
          {!loading && list && !list.listable && (
            <button className="btn btn-small btn-ghost" type="button" onClick={() => void launch('picker')}>
              在终端中选择历史
            </button>
          )}
          {!loading && list?.listable && list.sessions.length === 0 && <p className="hint">这个目录还没有历史对话</p>}
          {!loading && list?.listable && list.sessions.length > 0 && (
            <div className="ai-terminal-sessions">
              {list.sessions.map((session) => (
                <button key={session.id} className="ai-terminal-session" type="button" onClick={() => void launch('resume', session)}>
                  <span className="ai-terminal-title">{session.title}</span>
                  <span className="hint">{relativeTime(session.updatedAt)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
