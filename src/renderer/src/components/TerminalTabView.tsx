import { useEffect, useRef, useState } from 'react'
import { api, unwrap } from '../api'
import { stripAnsi } from '../format'
import { stopScript } from '../queries'
import { useRuns } from '../stores/runs'
import { useShells } from '../stores/shells'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { SHELL_CHOICES } from '../terminalPanel'
import {
  attachTerminal,
  bindTerminalInput,
  clearTerminal,
  ensureTerminal,
  fitTerminal,
  focusTerminal,
  handleTerminalContextMenu,
  searchTerminal
} from '../terminals'

interface Props {
  kind: 'terminal' | 'run'
  id: string
  active: boolean
  onPopOut?: () => void
  detached?: boolean
}

export function TerminalTabView({ kind, id, active, onPopOut, detached = false }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const renameRef = useRef<HTMLInputElement>(null)
  const shell = useShells((s) => (kind === 'terminal' ? s.sessions[id] : undefined))
  const shellName = useShells((s) => (kind === 'terminal' ? s.names[id] : undefined))
  const renameShell = useShells((s) => s.rename)
  const run = useRuns((s) => (kind === 'run' ? s.sessions[id] : undefined))
  const runUrl = useRuns((s) => (kind === 'run' ? s.urls[id] : undefined))
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [searchResult, setSearchResult] = useState({ current: 0, total: 0 })
  const [renameDraft, setRenameDraft] = useState<string | null>(null)
  const interactive = kind === 'terminal'

  useEffect(() => {
    ensureTerminal(id, interactive)
    if (ref.current) attachTerminal(id, ref.current, interactive)
  }, [id, interactive, detached])

  useEffect(() => {
    if (!interactive) return
    return bindTerminalInput(id, (data) => {
      void unwrap(api.shell.write(id, data)).catch(() => undefined)
    })
  }, [id, interactive])

  useEffect(() => {
    if (!active || !ref.current) return
    const sendSize = () => {
      const size = fitTerminal(id)
      if (interactive && size) void unwrap(api.shell.resize(id, size.cols, size.rows)).catch(() => undefined)
    }
    sendSize()
    if (interactive) {
      focusTerminal(id)
      useUi.getState().recordFocusedShell(id)
    }
    const owner = ref.current.ownerDocument.defaultView as (Window & typeof globalThis) | null
    const observer = new (owner?.ResizeObserver ?? ResizeObserver)(sendSize)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [id, active, interactive, detached])

  useEffect(() => {
    if (renameDraft === null) return
    const raf = requestAnimationFrame(() => {
      renameRef.current?.focus()
      renameRef.current?.select()
    })
    return () => cancelAnimationFrame(raf)
  }, [renameDraft !== null])

  const runSearch = (query: string, dir: 'next' | 'prev' = 'next') => {
    setSearchResult(searchTerminal(id, query, dir))
  }

  const copyAll = async () => {
    try {
      const text =
        kind === 'terminal'
          ? (await unwrap(api.shell.buffer(id))).text
          : await unwrap(api.runner.buffer(id))
      await navigator.clipboard.writeText(stripAnsi(text))
      toast.success('已复制全部内容')
    } catch (e) {
      toast.error(e, '复制失败')
    }
  }

  const title = kind === 'terminal' ? (shellName ?? shell?.title ?? '终端') : (run?.script ?? '脚本日志')
  const kindLabel =
    kind === 'terminal'
      ? (SHELL_CHOICES.find((o) => o.kind === shell?.kind)?.label ?? (shell?.ai ? 'AI 终端' : 'PowerShell'))
      : '脚本日志'
  const cwdOrStatus = kind === 'terminal' ? (shell?.cwd ?? '') : (run?.status === 'running' ? '运行中…' : `已退出 (${run?.exitCode ?? '-'})`)

  if (kind === 'terminal' && !shell) {
    return <div className="page hint">该终端会话已结束。</div>
  }
  if (kind === 'run' && !run) {
    return <div className="page hint">该脚本日志已关闭。</div>
  }

  return (
    <div
      className="term-tab-view"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault()
          e.stopPropagation()
          setSearchOpen(true)
          setTimeout(() => searchRef.current?.focus(), 0)
        }
      }}
    >
      <div className="term-tab-meta">
        <span className="term-tab-kind">{kindLabel}</span>
        {renameDraft !== null ? (
          <form
            className="term-tab-rename-form"
            onSubmit={(e) => {
              e.preventDefault()
              renameShell(id, renameDraft)
              setRenameDraft(null)
              requestAnimationFrame(() => focusTerminal(id))
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setRenameDraft(null)
                requestAnimationFrame(() => focusTerminal(id))
              }
            }}
          >
            <input
              ref={renameRef}
              value={renameDraft}
              maxLength={80}
              placeholder="终端名称"
              onChange={(e) => setRenameDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-small btn-primary">保存</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setRenameDraft(null)}>取消</button>
          </form>
        ) : (
          <span className="mono ellipsis term-tab-cwd" title={cwdOrStatus}>{cwdOrStatus || title}</span>
        )}
        <span className="spacer" />
        {runUrl && (
          <button type="button" className="btn btn-small" title={runUrl} onClick={() => void api.app.openExternal(runUrl)}>
            打开页面 ↗
          </button>
        )}
        {kind === 'terminal' && renameDraft === null && (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setRenameDraft(title)}>
            重命名
          </button>
        )}
        <button
          type="button"
          className={`btn btn-small btn-ghost${searchOpen ? ' active' : ''}`}
          onClick={() => {
            const next = !searchOpen
            setSearchOpen(next)
            if (next) setTimeout(() => searchRef.current?.focus(), 0)
          }}
        >
          查找
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => clearTerminal(id)}>
          清空
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => void copyAll()}>
          复制
        </button>
        {kind === 'run' && run?.status === 'running' && (
          <button
            type="button"
            className="btn btn-small btn-danger"
            onClick={() => {
              if (window.confirm(`停止脚本「${run.script}」？\n这会结束脚本进程。`)) stopScript(run.runId)
            }}
          >
            停止
          </button>
        )}
        {onPopOut && (
          <button type="button" className="btn btn-small btn-ghost" title="弹出到独立窗口" onClick={onPopOut}>
            {detached ? '停靠' : '弹出'}
          </button>
        )}
      </div>
      {searchOpen && (
        <div className="log-search-bar">
          <input
            ref={searchRef}
            value={searchText}
            aria-label="在终端中查找"
            placeholder="查找关键词"
            onChange={(e) => {
              setSearchText(e.target.value)
              runSearch(e.target.value, 'next')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                runSearch(searchText, e.shiftKey ? 'prev' : 'next')
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setSearchOpen(false)
                focusTerminal(id)
              }
            }}
          />
          <span className="mono muted log-search-count">
            {searchText ? `${searchResult.current}/${searchResult.total}` : '0/0'}
          </span>
          <button type="button" className="btn btn-small btn-ghost" disabled={!searchText || !searchResult.total} onClick={() => runSearch(searchText, 'prev')}>↑</button>
          <button type="button" className="btn btn-small btn-ghost" disabled={!searchText || !searchResult.total} onClick={() => runSearch(searchText, 'next')}>↓</button>
          <button type="button" className="icon-btn" onClick={() => { setSearchOpen(false); focusTerminal(id) }}>×</button>
        </div>
      )}
      <div
        ref={ref}
        className="terminal term-tab-canvas"
        onMouseDown={() => {
          if (interactive) {
            focusTerminal(id)
            useUi.getState().recordFocusedShell(id)
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          void handleTerminalContextMenu(id).then((res) => {
            if (res === 'copied') toast.success('已复制选中内容')
          })
        }}
      />
    </div>
  )
}