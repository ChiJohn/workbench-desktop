import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Project, RunSession, ShellKind, ShellOpenOptions, ShellSession } from '../../../shared/types'
import { api, unwrap } from '../api'
import { dirsMatch } from '../../../shared/aiTerminal'
import { stripAnsi } from '../format'
import { stopScript, usePrefs, useWorktrees } from '../queries'
import { pickWorktree } from '../../../core/git/worktrees'
import { useRuns } from '../stores/runs'
import { useShells } from '../stores/shells'
import { toast } from '../stores/toast'
import { useUi, type LogDock } from '../stores/ui'
import { AiTerminalMenu } from './AiTerminalMenu'
import { focusDetachedTerminal, useTerminalWindow } from './useTerminalWindow'
import { openInteractiveShell } from '../openShell'
import { adjacentTerminalTab, defaultShellKind, rememberShellKind, selectWorktreeTab, SHELL_CHOICES, terminalShortcut, terminalWorktreeKey, type TerminalTab } from '../terminalPanel'
import {
  attachTerminal,
  bindTerminalInput,
  clearTerminal,
  disposeTerminal,
  ensureTerminal,
  fitTerminal,
  focusTerminal,
  handleTerminalContextMenu,
  searchTerminal,
  setTerminalSearchHandler
} from '../terminals'

const LOG_HEIGHT_KEY = 'wb.logHeight'
const LOG_WIDTH_KEY = 'wb.logWidth'
const DEFAULT_LOG_HEIGHT = 280
const DEFAULT_LOG_WIDTH = 460

const DOCK_OPTIONS: { value: LogDock; icon: string; label: string }[] = [
  { value: 'workspace', icon: '▣', label: '终端主区（保留项目列表）' },
  { value: 'bottom', icon: '⬓', label: '停靠在底部' },
  { value: 'left', icon: '◧', label: '停靠在左侧分栏' },
  { value: 'right', icon: '◨', label: '停靠在右侧分栏' },
  { value: 'maximized', icon: '⛶', label: '最大化铺满' }
]

function clampLogHeight(h: number): number {
  const max = typeof window !== 'undefined' ? Math.max(240, Math.floor(window.innerHeight * 0.72)) : 640
  return Math.max(140, Math.min(max, Math.round(h)))
}

function clampLogWidth(w: number): number {
  return Math.max(280, Math.min(860, Math.round(w)))
}

function TerminalView({
  runId,
  visible,
  interactive,
  dock,
  detached
}: {
  runId: string
  visible: boolean
  interactive?: boolean
  dock: LogDock
  detached: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (ref.current) attachTerminal(runId, ref.current, Boolean(interactive))
  }, [runId, interactive, detached])

  useEffect(() => {
    if (!interactive) return
    return bindTerminalInput(runId, (data) => {
      void unwrap(api.shell.write(runId, data)).catch(() => undefined)
    })
  }, [runId, interactive])

  useEffect(() => {
    if (!visible || !ref.current) return
    const sendSize = () => {
      const size = fitTerminal(runId)
      if (interactive && size) void unwrap(api.shell.resize(runId, size.cols, size.rows)).catch(() => undefined)
    }
    sendSize()
    if (interactive) focusTerminal(runId)
    const owner = ref.current.ownerDocument.defaultView as (Window & typeof globalThis) | null
    const observer = new (owner?.ResizeObserver ?? ResizeObserver)(sendSize)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [runId, visible, interactive, dock, detached])

  return (
    <div
      ref={ref}
      className="terminal"
      style={{ display: visible ? 'block' : 'none' }}
      onMouseDown={() => {
        if (interactive && visible) focusTerminal(runId)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        void handleTerminalContextMenu(runId).then((res) => {
          if (res === 'copied') toast.success('已复制选中内容')
        })
      }}
    />
  )
}

function tabState(s: RunSession, stoppedByUser: boolean): 'running' | 'ok' | 'failed' {
  if (s.status === 'running') return 'running'
  return s.exitCode === 0 || stoppedByUser ? 'ok' : 'failed'
}

function shellState(s: ShellSession): 'running' | 'ok' | 'failed' {
  if (s.status === 'running') return 'running'
  return s.exitCode === 0 || s.exitCode === null ? 'ok' : 'failed'
}

export function LogPanel({ projects, onDetached }: { projects: Project[]; onDetached(detached: boolean): void }) {
  const terminalWindow = useTerminalWindow(onDetached)
  const detached = Boolean(terminalWindow.child)
  const ownerWindow = terminalWindow.child ?? window
  const { sessions, order, active, stoppedByUser, urls, setActive, remove } = useRuns()
  const shells = useShells()
  const logOpen = useUi((s) => s.logOpen)
  const setOpen = useUi((s) => s.setLogOpen)
  const logDock = useUi((s) => s.logDock)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const inMain = logDock === 'workspace' && !detached
  const open = logOpen && !(inMain && settingsOpen)
  const setLogDock = useUi((s) => s.setLogDock)
  const logTab = useUi((s) => s.logTab)
  const setLogTab = useUi((s) => s.setLogTab)
  const projectId = useUi((s) => s.projectId)
  const prefs = usePrefs()
  const worktrees = useWorktrees(projectId, Boolean(projectId))
  const focused = projects.find((item) => item.id === projectId)
  const aiCwd = focused
    ? pickWorktree(focused.repoPath, prefs.data?.repos[focused.id]?.worktreePath, worktrees.data ?? [])
    : null
  const bodyRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)

  const [height, setHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LOG_HEIGHT_KEY))
      return Number.isFinite(saved) && saved >= 140 ? clampLogHeight(saved) : DEFAULT_LOG_HEIGHT
    } catch {
      return DEFAULT_LOG_HEIGHT
    }
  })
  const [width, setWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LOG_WIDTH_KEY))
      return Number.isFinite(saved) && saved >= 280 ? clampLogWidth(saved) : DEFAULT_LOG_WIDTH
    } catch {
      return DEFAULT_LOG_WIDTH
    }
  })
  const [shellKind, setShellKind] = useState(defaultShellKind)
  const [destination, setDestination] = useState<'project' | 'home'>('project')
  const [scope, setScope] = useState<'all' | 'current'>(() => {
    try {
      return localStorage.getItem('wb.logScope') === 'current' ? 'current' : 'all'
    } catch {
      return 'all'
    }
  })
  const [mainAllKey, setMainAllKey] = useState<string | null>(null)
  const [lastShellByWorktree, setLastShellByWorktree] = useState<Record<string, string>>({})
  const [creatingShell, setCreatingShell] = useState(false)
  const openingShell = useRef(false)
  const launchOptions = useRef<HTMLDetailsElement>(null)
  const [rename, setRename] = useState<{ id: string; draft: string } | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [searchResult, setSearchResult] = useState<{ current: number; total: number }>({ current: 0, total: 0 })

  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? id

  const globalSelection = (() => {
    if (logTab?.kind === 'run' && sessions[logTab.id]) return logTab
    if (logTab?.kind === 'shell' && shells.sessions[logTab.id]) return logTab
    if (active && sessions[active]) return { kind: 'run' as const, id: active }
    const lastShell = shells.order[shells.order.length - 1]
    if (lastShell) return { kind: 'shell' as const, id: lastShell }
    return null
  })()
  const hasTabs = order.length > 0 || shells.order.length > 0
  const targetProjectId = destination === 'home' ? null : focused?.id ?? null
  const projectDirectory = focused && (prefs.isPending || (prefs.data?.repos[focused.id]?.worktreePath && worktrees.isPending))
    ? '正在解析项目目录…'
    : aiCwd
  const targetDirectory = targetProjectId ? projectDirectory : '用户目录'
  const scopeDir = aiCwd ?? focused?.repoPath ?? null
  const worktreeKey = scopeDir ? terminalWorktreeKey(scopeDir) : ''
  const mainScopeKey = JSON.stringify([projectId, worktreeKey])
  const effectiveScope = inMain ? (mainAllKey === mainScopeKey ? 'all' : 'current') : scope
  const scoped = effectiveScope === 'current' && Boolean(focused)
  const currentShellOrder = shells.order.filter((id) => {
    const shell = shells.sessions[id]
    return Boolean(shell && scopeDir && projectDirectory === scopeDir && dirsMatch(shell.cwd, scopeDir))
  })
  const visibleShellOrder = scoped
    ? currentShellOrder
    : shells.order
  const visibleRunOrder = scoped
    ? order.filter((runId) => sessions[runId]?.projectId === focused?.id)
    : order
  const totalCount = shells.order.length + order.length
  const currentCount = focused
    ? currentShellOrder.length + order.filter((runId) => sessions[runId]?.projectId === focused.id).length
    : 0
  const hasVisibleTabs = visibleShellOrder.length > 0 || visibleRunOrder.length > 0
  const tabOrder: TerminalTab[] = [
    ...visibleShellOrder.map((id): TerminalTab => ({ kind: 'shell', id })),
    ...visibleRunOrder.map((id): TerminalTab => ({ kind: 'run', id }))
  ]
  const latestRunningShell = [...visibleShellOrder].reverse().find((id) => shells.sessions[id]?.status === 'running')
  const selected = inMain && scoped
    ? selectWorktreeTab(tabOrder, logTab, lastShellByWorktree[worktreeKey], latestRunningShell)
    : globalSelection
  const currentRun = selected?.kind === 'run' ? sessions[selected.id] : undefined
  const currentShell = selected?.kind === 'shell' ? shells.sessions[selected.id] : undefined
  const requestedShell = logTab?.kind === 'shell' ? shells.sessions[logTab.id] : undefined

  const runningTarget = currentShell?.status === 'running' ? currentShell.id : latestRunningShell ?? null
  useEffect(() => {
    useUi.getState().setMainTerminalTarget(inMain ? { projectId, shellId: runningTarget } : null)
  }, [inMain, projectId, runningTarget])

  useEffect(() => {
    if (!requestedShell) return
    const key = terminalWorktreeKey(requestedShell.cwd)
    const id = requestedShell.id
    setLastShellByWorktree((prior) => prior[key] === id ? prior : { ...prior, [key]: id })
  }, [requestedShell])

  // An explicit selection (TAPD dispatch, project list, etc.) must still reveal
  // an out-of-scope tab. A worktree change alone must never reveal another cwd.
  const lastRequest = useRef({ key: mainScopeKey, tab: logTab })
  useEffect(() => {
    const prior = lastRequest.current
    lastRequest.current = { key: mainScopeKey, tab: logTab }
    if (prior.key !== mainScopeKey) {
      setMainAllKey(null)
      return
    }
    if (!inMain || !focused || !logTab || prior.tab === logTab) return
    const outsideScope = logTab.kind === 'shell'
      ? requestedShell && scopeDir && !dirsMatch(requestedShell.cwd, scopeDir)
      : sessions[logTab.id] && sessions[logTab.id].projectId !== focused.id
    if (outsideScope) setMainAllKey(mainScopeKey)
  }, [inMain, focused, scopeDir, mainScopeKey, logTab, requestedShell, sessions])

  const changeScope = (next: 'all' | 'current') => {
    if (inMain) {
      setMainAllKey(next === 'all' ? mainScopeKey : null)
      return
    }
    setScope(next)
    try {
      localStorage.setItem('wb.logScope', next)
    } catch {
      // ignore storage errors
    }
  }

  // 切换项目或工作树时，若终端面板已展开，自动聚焦该工作树下运行中的终端（不强行展开收起的面板）
  const prevFollowKey = useRef<string>('')
  useEffect(() => {
    const key = `${projectId ?? ''}|${scopeDir ?? ''}`
    if (key === prevFollowKey.current) return
    prevFollowKey.current = key
    if (inMain || !open || !focused || !scopeDir) return
    const currentS = logTab?.kind === 'shell' ? shells.sessions[logTab.id] : undefined
    if (currentS && dirsMatch(currentS.cwd, scopeDir)) return
    const matchRunning = [...shells.order]
      .reverse()
      .find((id) => {
        const s = shells.sessions[id]
        return s && s.status === 'running' && dirsMatch(s.cwd, scopeDir)
      })
    if (matchRunning) {
      setLogTab({ kind: 'shell', id: matchRunning })
    }
  }, [projectId, scopeDir, inMain, open, focused, logTab, shells.order, shells.sessions, setLogTab])

  const activateTab = (tab: TerminalTab, focus = false) => {
    if (tab.kind === 'run') setActive(tab.id)
    if (tab.id !== selected?.id) {
      setSearchText('')
      setSearchResult({ current: 0, total: 0 })
      setRename(null)
    }
    setLogTab(tab)
    setOpen(true)
    if (focus) requestAnimationFrame(() => focusTerminal(tab.id))
  }

  useEffect(() => {
    setTerminalSearchHandler(() => {
      setSearchOpen(true)
      setTimeout(() => searchInputRef.current?.focus(), 0)
    })
    return () => setTerminalSearchHandler(null)
  }, [])

  useEffect(() => {
    if (!rename) return
    const frame = requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [rename?.id])

  const onPanelKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (event.key === '`' || event.code === 'Backquote') {
      event.preventDefault()
      if (event.repeat) return
      if (focusDetachedTerminal()) {
        if (selected) focusTerminal(selected.id)
        return
      }
      const ui = useUi.getState()
      const action = terminalShortcut(open, inMain ? selected : ui.logTab, ui.lastShellId,
        inMain ? visibleShellOrder : useShells.getState().order)
      if (action.kind === 'show') activateTab({ kind: 'shell', id: action.id }, true)
      else if (action.kind === 'hide') setOpen(false)
      else void openShell()
    } else if (open && (event.key === 'PageUp' || event.key === 'PageDown') &&
      (event.target as Element | null)?.closest?.('.log-panel')) {
      event.preventDefault()
      const next = adjacentTerminalTab(tabOrder, selected, event.key === 'PageUp' ? -1 : 1)
      if (next) activateTab(next, true)
    }
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onPanelKey(event)
    window.addEventListener('keydown', onKeyDown)
    if (ownerWindow !== window) ownerWindow.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (ownerWindow !== window) ownerWindow.removeEventListener('keydown', onKeyDown)
    }
  }, [ownerWindow])

  useEffect(() => {
    const closeOptions = (event: PointerEvent) => {
      const options = launchOptions.current
      if (options?.open && !event.composedPath().includes(options)) options.open = false
    }
    ownerWindow.addEventListener('pointerdown', closeOptions)
    return () => ownerWindow.removeEventListener('pointerdown', closeOptions)
  }, [ownerWindow])

  const runSearch = (query: string, dir: 'next' | 'prev' = 'next') => {
    if (!selected) return
    setSearchResult(searchTerminal(selected.id, query, dir))
  }

  const close = async (runId: string) => {
    try {
      await unwrap(api.runner.dispose(runId))
    } catch (e) {
      toast.error(e, '关闭失败')
      return
    }
    disposeTerminal(runId)
    remove(runId)
    if (selected?.kind === 'run' && selected.id === runId) setLogTab(null)
  }

  const closeShell = async (id: string) => {
    const shell = shells.sessions[id]
    if (shell?.status === 'running') {
      const title = shells.names[id] ?? shell.title
      const impact = shell.ai ? '会结束正在运行的 AI 及其子进程。' : '会结束此终端及其中运行的进程。'
      if (!ownerWindow.confirm(`关闭「${title}」？\n${impact}`)) return
    }
    const neighbors = shells.order.filter((item) => item !== id)
    const next = neighbors[Math.min(shells.order.indexOf(id), neighbors.length - 1)]
    try {
      await unwrap(api.shell.close(id))
    } catch (e) {
      toast.error(e, '关闭终端失败')
      return
    }
    disposeTerminal(id)
    shells.remove(id)
    if (useUi.getState().logTab?.id === id || (selected?.id === id && !useUi.getState().logTab)) {
      setLogTab(next && !(inMain && scoped) ? { kind: 'shell', id: next } : null)
    }
  }

  const copy = async () => {
    try {
      const text =
        selected?.kind === 'shell'
          ? (await unwrap(api.shell.buffer(selected.id))).text
          : selected?.kind === 'run'
            ? await unwrap(api.runner.buffer(selected.id))
            : ''
      await navigator.clipboard.writeText(stripAnsi(text))
      toast.success('已复制全部日志')
    } catch (e) {
      toast.error(e, '复制失败')
    }
  }

  const shellSize = () => {
    const w = bodyRef.current?.clientWidth || window.innerWidth
    return {
      cols: Math.max(80, Math.floor((w - 24) / 7.6)),
      rows: Math.max(16, Math.floor((height - 16) / 16))
    }
  }

  const openShell = async (id = focused?.id ?? null, kind = shellKind) => {
    if (openingShell.current) return
    openingShell.current = true
    setCreatingShell(true)
    try {
      if (await openInteractiveShell(id, kind, shellSize()) && launchOptions.current) launchOptions.current.open = false
    } finally {
      openingShell.current = false
      setCreatingShell(false)
    }
  }

  const openAiShell = async (options: ShellOpenOptions, line: string, sessionId: string | null) => {
    if (sessionId && options.ai) {
      const existing = Object.values(shells.sessions).find(
        (item) => item.status === 'running' && item.ai?.tool === options.ai?.tool && item.ai?.sessionId === sessionId
      )
      if (existing) {
        setLogTab({ kind: 'shell', id: existing.id })
        setOpen(true)
        setTimeout(() => focusTerminal(existing.id), 0)
        return
      }
    }
    const { cols, rows } = shellSize()
    const session = await unwrap(api.shell.open(projectId, cols, rows, 'powershell', options))
    ensureTerminal(session.id, true)
    shells.upsert(session)
    setLogTab({ kind: 'shell', id: session.id })
    setOpen(true)
    await unwrap(api.shell.write(session.id, `${line}\r`))
    setTimeout(() => focusTerminal(session.id), 50)
  }

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    if (logDock === 'left' || logDock === 'right') {
      const startX = e.clientX
      const startW = e.currentTarget.closest('.log-panel')?.getBoundingClientRect().width ?? width
      let latest = startW
      const onMove = (ev: PointerEvent) => {
        const delta = logDock === 'right' ? startX - ev.clientX : ev.clientX - startX
        latest = clampLogWidth(startW + delta)
        setWidth(latest)
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        try {
          localStorage.setItem(LOG_WIDTH_KEY, String(latest))
        } catch {
          // ignore
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    const startY = e.clientY
    const startH = height
    let latest = startH
    const onMove = (ev: PointerEvent) => {
      latest = clampLogHeight(startH + (startY - ev.clientY))
      setHeight(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try {
        localStorage.setItem(LOG_HEIGHT_KEY, String(latest))
      } catch {
        // ignore
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const activeUrl = currentRun ? urls[currentRun.runId] : undefined
  const isSideDock = logDock === 'left' || logDock === 'right'
  const panelStyle =
    open && isSideDock && !detached ? { width: `${width}px` } : undefined
  const bodyStyle =
    open && (inMain ? hasVisibleTabs : hasTabs)
      ? logDock === 'bottom' && !detached
        ? { display: 'block', height: `${height}px` }
        : { display: 'block' }
      : { display: 'none' }

  return (
    <>
    <div ref={terminalWindow.slot} className="terminal-panel-host" />
    {createPortal(
    <section className={`log-panel ${detached ? 'detached' : `dock-${logDock}`}${open ? ' open' : ''}`} style={panelStyle}>
      {!detached && open && hasTabs && logDock !== 'maximized' && !inMain && (
        <div
          className={`log-resizer resizer-${logDock}`}
          title={isSideDock ? '左右拖动调整终端宽度' : '上下拖动调整终端高度'}
          onPointerDown={startResize}
        />
      )}
      <div className="log-header">
        {!detached && <button className="icon-btn" title={inMain && open ? '返回上一个页面' : open ? '收起' : '展开'} onClick={() => setOpen(!open)}>
          {inMain && open ? '←' : open ? '▾' : '▸'}
        </button>}
        <span className="log-title">终端与日志</span>
        {inMain && focused && (
          <span className="log-worktree-context ellipsis" title={projectDirectory ?? focused.repoPath}>
            {focused.name} · {worktrees.data?.find((tree) => scopeDir && dirsMatch(tree.path, scopeDir))?.branch
              ?? scopeDir?.split(/[\\/]/).filter(Boolean).at(-1)}
          </span>
        )}
        {focused && hasTabs && (
          <div className="log-scope-switch" role="group" aria-label="终端筛选范围">
            <button
              type="button"
              className={`log-scope-btn${effectiveScope === 'current' ? ' on' : ''}`}
              title="只显示当前项目/工作树的终端与日志"
              aria-pressed={effectiveScope === 'current'}
              onClick={() => changeScope('current')}
            >
              当前 <span className="tnum">{currentCount}</span>
            </button>
            <button
              type="button"
              className={`log-scope-btn${effectiveScope === 'all' ? ' on' : ''}`}
              title="显示全部终端与日志"
              aria-pressed={effectiveScope === 'all'}
              onClick={() => changeScope('all')}
            >
              全部 <span className="tnum">{totalCount}</span>
            </button>
          </div>
        )}
        {activeUrl && (
          <button
            className="btn btn-small"
            title={activeUrl}
            onClick={() => void api.app.openExternal(activeUrl)}
          >
            打开页面 ↗
          </button>
        )}
        <div className="shell-launch">
          <button type="button" className="btn btn-small" disabled={creatingShell}
            title={`${projectDirectory ?? '用户目录'} · ${SHELL_CHOICES.find((option) => option.kind === shellKind)?.label ?? shellKind}`}
            onClick={() => void openShell()}>
            {creatingShell ? '正在新建…' : `＋终端 · ${focused?.name ?? '用户目录'}`}
          </button>
          <details className="shell-launch-options" ref={launchOptions} onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.stopPropagation()
              event.currentTarget.open = false
              event.currentTarget.querySelector('summary')?.focus()
            }
          }}>
            <summary className="btn btn-small" title="新建终端选项" aria-label="新建终端选项">▾</summary>
            <div className="shell-launch-menu form">
              <label>
                <span>启动目录</span>
                <select value={targetProjectId ? 'project' : 'home'} onChange={(event) =>
                  setDestination(event.target.value === 'home' ? 'home' : 'project')
                }>
                  {focused && <option value="project">{focused.name}（当前项目）</option>}
                  <option value="home">用户目录</option>
                </select>
              </label>
              <p className="hint mono">{targetDirectory}</p>
              <label>
                <span>Shell</span>
                <select value={shellKind} onChange={(event) => {
                  const kind = event.target.value as ShellKind
                  setShellKind(kind)
                  rememberShellKind(kind)
                }}>
                  {SHELL_CHOICES.map((option) => <option key={option.kind} value={option.kind}>{option.label}</option>)}
                </select>
              </label>
              <button type="button" className="btn btn-small btn-primary" disabled={creatingShell} onClick={() => void openShell(targetProjectId)}>打开终端</button>
            </div>
          </details>
        </div>
        <div className="log-actions">
          <AiTerminalMenu
            cwd={aiCwd}
            projectName={focused?.name ?? null}
            dropUp={!detached && logDock === 'bottom'}
            ownerWindow={ownerWindow}
            openShell={openAiShell}
          />
          {(currentRun || currentShell) && (
            <>
              <button
                className={`btn btn-small btn-ghost${searchOpen ? ' active' : ''}`}
                title="在终端中搜索（Ctrl+F）"
                onClick={() => {
                  const next = !searchOpen
                  setSearchOpen(next)
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 0)
                }}
              >
                查找
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => selected && clearTerminal(selected.id)}>
                清空
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => void copy()}>
                复制全部
              </button>
            </>
          )}
          {currentRun?.status === 'running' && (
            <button className="btn btn-small btn-danger" onClick={() => {
              if (ownerWindow.confirm(`停止脚本「${currentRun.script}」？\n这会结束脚本进程。`)) stopScript(currentRun.runId)
            }}>
              停止
            </button>
          )}
          <button type="button" className="btn btn-small" onClick={() => {
            if (detached) terminalWindow.dock()
            else {
              setOpen(true)
              terminalWindow.detach()
            }
          }}>{detached ? '停靠回工作台' : '弹出终端'}</button>
          {!detached && <div className="log-dock-group" title="切换终端布局（主区 / 底部 / 左侧 / 右侧 / 最大化）">
            {logDock === 'maximized' && (
              <button
                type="button"
                className="btn btn-small"
                title="退出最大化，恢复分栏尺寸"
                onClick={() => setLogDock('maximized')}
              >
                还原窗口
              </button>
            )}
            {DOCK_OPTIONS.map((opt) => {
              const isMax = opt.value === 'maximized'
              const active = logDock === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`icon-btn dock-btn${active ? ' on' : ''}`}
                  title={isMax && active ? '还原回最大化前的位置' : opt.label}
                  aria-label={opt.label}
                  aria-pressed={active}
                  onClick={() => setLogDock(opt.value)}
                >
                  {isMax && active ? '❐' : opt.icon}
                </button>
              )
            })}
          </div>}
        </div>
      </div>
      {hasTabs ? (
        hasVisibleTabs ? (
        <div className="log-tab-groups" title="在面板内用 Ctrl+PageUp / Ctrl+PageDown 切换标签">
          {visibleShellOrder.length > 0 && (
            <div className="log-tab-group" role="group" aria-label="交互终端">
              <span className="log-group-label">终端</span>
              <div className="log-tabs">
                {visibleShellOrder.map((id) => {
                  const s = shells.sessions[id]
                  const state = shellState(s)
                  const name = shells.names[id] ?? s.title
                  const on = currentShell?.id === id
                  return (
                    <div key={id} className={`log-tab${on ? ' active' : ''} ${state}`}>
                      <button type="button" className="log-tab-select" aria-pressed={on}
                        title={`${name} · ${SHELL_CHOICES.find((option) => option.kind === s.kind)?.label ?? 'PowerShell'}\n${s.cwd}\n双击可重命名`}
                        onClick={() => activateTab({ kind: 'shell', id }, true)}
                        onDoubleClick={() => setRename({ id, draft: name })}>
                        <span className={`tab-dot ${state}`} />
                        <span className="ellipsis">{name}</span>
                        {state === 'failed' && s.exitCode !== null && <span className="exit-code">({s.exitCode})</span>}
                      </button>
                      <button type="button" className="tab-close" title="关闭终端" aria-label={`关闭终端：${name}`} onClick={() => void closeShell(id)}>×</button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {visibleRunOrder.length > 0 && (
            <div className="log-tab-group" role="group" aria-label="脚本日志">
              <span className="log-group-label">脚本日志</span>
              <div className="log-tabs">
                {visibleRunOrder.map((runId) => {
                  const s = sessions[runId]
                  const state = tabState(s, Boolean(stoppedByUser[runId]))
                  const on = currentRun?.runId === runId
                  const title = `${nameOf(s.projectId)}:${s.script}`
                  return (
                    <div key={runId} className={`log-tab${on ? ' active' : ''} ${state}`}>
                      <button type="button" className="log-tab-select" aria-pressed={on} title={title}
                        onClick={() => activateTab({ kind: 'run', id: runId })}>
                        <span className={`tab-dot ${state}`} />
                        <span className="ellipsis">{title}</span>
                        {state === 'failed' && <span className="exit-code">({s.exitCode})</span>}
                      </button>
                      {s.status === 'exited' && <button type="button" className="tab-close" aria-label={`关闭日志：${title}`} onClick={() => void close(runId)}>×</button>}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        ) : open && (
          <div className="log-empty-scoped hint">
            <span>当前工作树暂无终端或日志。</span>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => changeScope('all')}>
              查看全部（{totalCount}）
            </button>
          </div>
        )
      ) : open && <p className="log-empty hint">新建终端，或从项目运行脚本查看日志。</p>}
      {open && currentShell && (
        <div className="log-shell-meta">
          <span className="log-shell-kind">{SHELL_CHOICES.find((option) => option.kind === currentShell.kind)?.label ?? 'PowerShell'}</span>
          <span className="mono ellipsis log-shell-cwd" title={currentShell.cwd}>{currentShell.cwd}</span>
          {rename?.id === currentShell.id ? (
            <form className="log-shell-rename-form" onSubmit={(event) => {
              event.preventDefault()
              shells.rename(currentShell.id, rename.draft)
              setRename(null)
              requestAnimationFrame(() => focusTerminal(currentShell.id))
            }} onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                setRename(null)
                requestAnimationFrame(() => focusTerminal(currentShell.id))
              }
            }}>
              <input ref={renameInputRef} aria-label="终端名称" placeholder="留空恢复默认名称" maxLength={80}
                value={rename.draft} onChange={(event) => setRename({ id: currentShell.id, draft: event.target.value })} />
              <button type="submit" className="btn btn-small btn-primary log-shell-rename-btn">保存</button>
              <button type="button" className="btn btn-small btn-ghost log-shell-rename-btn" onClick={() => {
                setRename(null)
                requestAnimationFrame(() => focusTerminal(currentShell.id))
              }}>取消</button>
            </form>
          ) : (
            <button type="button" className="btn btn-small btn-ghost log-shell-rename"
              title="重命名当前终端（也可双击终端标签）"
              onClick={() => setRename({ id: currentShell.id, draft: shells.names[currentShell.id] ?? currentShell.title })}>
              重命名
            </button>
          )}
        </div>
      )}
      {open && hasTabs && searchOpen && (
        <div className="log-search-bar">
          <input
            ref={searchInputRef}
            value={searchText}
            aria-label="在终端中查找"
            placeholder="查找关键词"
            title="Enter 查找下一个，Shift+Enter 查找上一个"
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
                if (selected) focusTerminal(selected.id)
              }
            }}
          />
          <span className="mono muted log-search-count">
            {searchText ? `${searchResult.current}/${searchResult.total}` : '0/0'}
          </span>
          <button
            className="btn btn-small btn-ghost"
            type="button"
            disabled={!searchText || searchResult.total === 0}
            title="上一个（Shift+Enter）"
            onClick={() => runSearch(searchText, 'prev')}
          >
            ↑
          </button>
          <button
            className="btn btn-small btn-ghost"
            type="button"
            disabled={!searchText || searchResult.total === 0}
            title="下一个（Enter）"
            onClick={() => runSearch(searchText, 'next')}
          >
            ↓
          </button>
          <button
            className="icon-btn"
            type="button"
            title="关闭查找（Esc）"
            onClick={() => {
              setSearchOpen(false)
              if (selected) focusTerminal(selected.id)
            }}
          >
            ×
          </button>
        </div>
      )}
      <div
        ref={bodyRef}
        className="log-body"
        style={bodyStyle}
      >
        {order.map((runId) => (
          <TerminalView
            key={runId}
            runId={runId}
            dock={logDock}
            detached={detached}
            visible={open && selected?.kind === 'run' && selected.id === runId}
          />
        ))}
        {shells.order.map((id) => (
          <TerminalView
            key={id}
            runId={id}
            dock={logDock}
            detached={detached}
            interactive
            visible={open && selected?.kind === 'shell' && selected.id === id}
          />
        ))}
      </div>
    </section>, terminalWindow.host)}
    </>
  )
}
