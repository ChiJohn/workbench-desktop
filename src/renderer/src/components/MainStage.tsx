import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { type UseQueryResult } from '@tanstack/react-query'
import type { StatusMap } from '../../../shared/ipc'
import type { CnbSummaryItem, Prefs, Project, RegistryResult, TapdBoard, TapdStatus } from '../../../shared/types'
import {
  emptyContextLayout,
  projectIdFromContextKey,
  worktreePathKeyFromContextKey,
  type PaneId,
  type WorkbenchTab
} from '../../../shared/workbenchLayout'
import { api, unwrap } from '../api'
import { openInteractiveShell } from '../openShell'
import { openAgentChat } from '../openChat'
import { useAgentChats } from '../stores/agentChats'
import { useShells } from '../stores/shells'
import { useRuns } from '../stores/runs'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { disposeTerminal } from '../terminals'
import { AllChangesView } from './AllChangesView'
import { ApifoxWebPage } from './ApifoxWebPage'
import { BookmarksPage } from './BookmarksPage'
import { ChatTabView } from './ChatTabView'
import { ContextDrawer } from './ContextDrawer'
import { EmptyState } from './EmptyState'
import { FileInspectorView } from './FileInspector'
import { KnowledgePage } from './KnowledgePage'
import { MulticaWebPage } from './MulticaWebPage'
import { Overview } from './Overview'
import { ReportsPage } from './ReportsPage'
import { Settings } from './Settings'
import { TasksPage } from './TasksPage'
import { TerminalTabView } from './TerminalTabView'

const TasksPane = memo(TasksPage)
const ReportsPane = memo(ReportsPage)
const KnowledgePane = memo(KnowledgePage)
const BookmarksPane = memo(BookmarksPage)
const OverviewPane = memo(Overview)

const NARROW_SPLIT_PX = 720

/** 命令面板等入口请求打开「新建任务」弹窗 */
export const NEW_TASK_OPEN_EVENT = 'wb:new-task-open'

export function requestNewTask(): void {
  window.dispatchEvent(new Event(NEW_TASK_OPEN_EVENT))
}

/** 命令面板等入口请求打开聊天 */
export const CHAT_OPEN_EVENT = 'wb:chat-open'

export function requestChat(): void {
  window.dispatchEvent(new Event(CHAT_OPEN_EVENT))
}

function tabBadge(tab: WorkbenchTab): string {
  switch (tab.kind) {
    case 'terminal': return '>_'
    case 'run': return '▶'
    case 'chat': return '✦'
    case 'file': return '文'
    case 'diff': return '±'
    case 'changes': return '⊞'
    case 'multica': return '◈'
    case 'apifox': return '⚡'
    case 'page': return '⊞'
  }
}

interface Props {
  coveredByTerminal: boolean
  projects: Project[]
  registry?: RegistryResult
  registryLoading: boolean
  registryFetching: boolean
  registryError: Error | null
  prefs?: Prefs
  status?: StatusMap
  tapdStatus?: TapdStatus
  apifoxStatus?: TapdStatus
  cnbStatus?: TapdStatus
  board: UseQueryResult<TapdBoard>
  builds?: CnbSummaryItem[]
  statusLoading: boolean
}

export function MainStage({
  projects,
  registry,
  registryLoading,
  registryFetching,
  registryError,
  prefs,
  status,
  tapdStatus,
  apifoxStatus,
  cnbStatus,
  board,
  builds,
  statusLoading
}: Props) {
  const activeContextKey = useUi((s) => s.activeContextKey)
  const layouts = useUi((s) => s.layouts)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const contextTab = useUi((s) => s.contextTab)
  const activateTab = useUi((s) => s.activateTab)
  const focusPane = useUi((s) => s.focusPane)
  const closeTab = useUi((s) => s.closeTab)
  const openTab = useUi((s) => s.openTab)
  const openHomePage = useUi((s) => s.openHomePage)
  const openAllChanges = useUi((s) => s.openAllChanges)
  const setSplitDirection = useUi((s) => s.setSplitDirection)
  const setSplitRatio = useUi((s) => s.setSplitRatio)
  const moveTabToOtherPane = useUi((s) => s.moveTabToOtherPane)
  const cleanupMissingProjects = useUi((s) => s.cleanupMissingProjects)

  const shells = useShells()
  const runs = useRuns()
  const panesRef = useRef<HTMLDivElement>(null)
  const [narrowSplit, setNarrowSplit] = useState(false)
  const [addMenuPane, setAddMenuPane] = useState<PaneId | null>(null)
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskNote, setNewTaskNote] = useState('')
  const [newTaskBusy, setNewTaskBusy] = useState(false)

  const closeNewTask = () => {
    if (newTaskBusy) return
    setNewTaskOpen(false)
    setNewTaskTitle('')
    setNewTaskNote('')
  }

  const submitNewTask = async (openAfter = false) => {
    const title = newTaskTitle.trim()
    if (!title || newTaskBusy) return
    setNewTaskBusy(true)
    try {
      const list = await unwrap(api.localTask.add({ title, note: newTaskNote.trim() }))
      const created = list.find((item) => item.title === title) ?? list[0]
      setNewTaskOpen(false)
      setNewTaskTitle('')
      setNewTaskNote('')
      toast.success('已新建任务', title)
      if (openAfter && created) useUi.getState().openLocalTask(created.id)
    } catch (error) {
      toast.error(error, '创建任务失败')
    } finally {
      setNewTaskBusy(false)
    }
  }

  const layout = layouts[activeContextKey] ?? emptyContextLayout(activeContextKey)
  const projectId = projectIdFromContextKey(activeContextKey)
  const project = projectId ? projects.find((item) => item.id === projectId) : undefined
  const showContextDrawer = Boolean(project?.available && contextTab && !settingsOpen)

  // Clean up layouts for removed projects once registry settles
  useEffect(() => {
    if (registryLoading || registryFetching || projects.length === 0) return
    cleanupMissingProjects(projects.map((p) => p.id))
  }, [projects, registryLoading, registryFetching, cleanupMissingProjects])

  // Collapse dual split gracefully when main area gets narrow
  useEffect(() => {
    const el = panesRef.current
    if (!el) return
    const measure = () => {
      if (el.clientWidth < 1) return
      setNarrowSplit(el.clientWidth < NARROW_SPLIT_PX)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!addMenuPane) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.pane-add-wrap')) {
        setAddMenuPane(null)
      }
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [addMenuPane])

  // Unified Orca keyboard shortcuts
  useEffect(() => {
    const openChatInFocusedPane = () => {
      const ui = useUi.getState()
      const cur = ui.layouts[ui.activeContextKey] ?? emptyContextLayout(ui.activeContextKey)
      const targetProjectId = projectIdFromContextKey(ui.activeContextKey)
      setAddMenuPane(null)
      if (targetProjectId) void openAgentChat(targetProjectId, 'cursor', cur.focusedPaneId)
      else ui.setAssistantOpen(true)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      const ui = useUi.getState()
      const mod = (event.ctrlKey || event.metaKey) && !event.altKey
      const key = event.key.toLowerCase()
      const inXterm = event.target instanceof HTMLElement && Boolean(event.target.closest('.xterm'))

      if (mod && !event.shiftKey && event.key === ',') {
        event.preventDefault()
        ui.toggleSettings()
        return
      }

      if (event.key === 'Escape' && ui.settingsOpen) {
        if (document.querySelector('.modal-mask')) return
        const target = event.target
        if (target instanceof HTMLElement && target.closest('input, textarea, select')) return
        event.preventDefault()
        ui.closeSettings()
        return
      }

      if (ui.settingsOpen || ui.commandOpen) return

      if (mod && event.shiftKey && (key === 'e' || key === 'g')) {
        if (!ui.projectId) return
        event.preventDefault()
        ui.toggleContextTab(key === 'e' ? 'files' : 'changes')
        return
      }

      if (mod && !event.shiftKey && event.key === '\\') {
        if (!ui.projectId) return
        event.preventDefault()
        ui.toggleContextDrawer()
        return
      }

      if (mod && event.shiftKey && key === 'd') {
        event.preventDefault()
        const cur = ui.layouts[ui.activeContextKey] ?? emptyContextLayout(ui.activeContextKey)
        ui.setSplitDirection(cur.splitDirection === 'none' ? 'row' : 'none')
        return
      }

      if (mod && !event.shiftKey && key === 'n' && !inXterm) {
        const openDialog = document.querySelector('.modal-mask[aria-label="新建任务"]')
        if (openDialog) {
          event.preventDefault()
          openDialog.querySelector('input')?.focus()
          return
        }
        if (document.querySelector('.modal-mask')) return
        event.preventDefault()
        setAddMenuPane(null)
        setNewTaskOpen(true)
        return
      }

      if (mod && event.shiftKey && key === 't') {
        if (document.querySelector('.modal-mask')) return
        event.preventDefault()
        openChatInFocusedPane()
        return
      }

      if (mod && !event.shiftKey && key === 't' && !inXterm) {
        event.preventDefault()
        void openInteractiveShell(ui.projectId)
        return
      }

      if (mod && !event.shiftKey && (key === 'w' || event.key === 'F4') && !(inXterm && key === 'w')) {
        if (document.querySelector('.modal-mask')) return
        const cur = ui.layouts[ui.activeContextKey] ?? emptyContextLayout(ui.activeContextKey)
        const activeId = cur.panes[cur.focusedPaneId].activeTabId
        if (!activeId) return
        event.preventDefault()
        ui.closeTab(activeId)
        return
      }

      if (mod && !event.shiftKey && (event.key === 'PageUp' || event.key === 'PageDown')) {
        event.preventDefault()
        ui.cycleActiveTab(event.key === 'PageUp' ? -1 : 1)
        return
      }

      if (mod && !event.shiftKey && (event.key === '`' || event.code === 'Backquote')) {
        event.preventDefault()
        const cur = ui.layouts[ui.activeContextKey] ?? emptyContextLayout(ui.activeContextKey)
        const lastShell = ui.lastFocusedShellByContext[ui.activeContextKey]
        if (lastShell && useShells.getState().sessions[lastShell]?.status === 'running') {
          ui.setLogTab({ kind: 'shell', id: lastShell })
        } else {
          const termTab = Object.values(cur.tabs).find(
            (t) => t.kind === 'terminal' && useShells.getState().sessions[t.shellId]?.status === 'running'
          )
          if (termTab && termTab.kind === 'terminal') ui.setLogTab({ kind: 'shell', id: termTab.shellId })
          else void openInteractiveShell(ui.projectId)
        }
      }
    }
    const onOpenNewTask = () => {
      const ui = useUi.getState()
      if (ui.settingsOpen) ui.closeSettings()
      const openDialog = document.querySelector('.modal-mask[aria-label="新建任务"]')
      if (openDialog) {
        openDialog.querySelector('input')?.focus()
        return
      }
      if (document.querySelector('.modal-mask:not(.cmdk-mask)')) return
      setAddMenuPane(null)
      setNewTaskOpen(true)
    }
    const onOpenChat = () => {
      const ui = useUi.getState()
      if (ui.settingsOpen) ui.closeSettings()
      if (document.querySelector('.modal-mask:not(.cmdk-mask)')) return
      openChatInFocusedPane()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener(NEW_TASK_OPEN_EVENT, onOpenNewTask)
    window.addEventListener(CHAT_OPEN_EVENT, onOpenChat)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(NEW_TASK_OPEN_EVENT, onOpenNewTask)
      window.removeEventListener(CHAT_OPEN_EVENT, onOpenChat)
    }
  }, [])

  const handleCloseTab = async (tab: WorkbenchTab) => {
    if (tab.kind === 'terminal') {
      const shell = shells.sessions[tab.shellId]
      if (shell?.status === 'running') {
        const name = shells.names[tab.shellId] ?? shell.title
        if (!window.confirm(`关闭「${name}」？\n这会结束该终端及其中运行的进程。`)) return
      }
      try {
        await unwrap(api.shell.close(tab.shellId))
      } catch (e) {
        toast.error(e, '关闭终端失败')
      }
      disposeTerminal(tab.shellId)
      shells.remove(tab.shellId)
    } else if (tab.kind === 'run') {
      const run = runs.sessions[tab.runId]
      if (run?.status === 'running') {
        if (!window.confirm(`关闭并停止脚本「${run.script}」？`)) return
        try {
          await unwrap(api.runner.stop(tab.runId))
        } catch {
          // ignore
        }
      }
      try {
        await unwrap(api.runner.dispose(tab.runId))
      } catch {
        // ignore
      }
      disposeTerminal(tab.runId)
      runs.remove(tab.runId)
    } else if (tab.kind === 'chat') {
      try {
        await unwrap(api.agent.close(tab.chatId))
      } catch {
        // ignore
      }
      useAgentChats.getState().remove(tab.chatId)
    }
    closeTab(tab.id)
  }

  const startSplitResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const el = panesRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const isCol = layout.splitDirection === 'col'
    const onMove = (ev: PointerEvent) => {
      const raw = isCol ? (ev.clientY - rect.top) / rect.height : (ev.clientX - rect.left) / rect.width
      setSplitRatio(raw)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const renderTabContent = (tab: WorkbenchTab, paneActive: boolean) => {
    if (tab.kind === 'page') {
      if (tab.page === 'home') {
        if (registryLoading) return <div className="page hint">读取项目列表…</div>
        if (registryError) return <EmptyState message={`${registryError.message}。可以在「设置」里用「初始化 vault」建一个新库`} />
        if (projects.length === 0) {
          return (
            <EmptyState
              message="还没有项目。点「新增项目」登记本机目录，或从远程仓库克隆"
              actionLabel="新增项目"
              onAction={() => useUi.getState().openProjectEditor({ mode: 'add' })}
            />
          )
        }
        return <OverviewPane projects={projects} status={status} builds={builds} tasks={board.data?.items} loading={statusLoading} />
      }
      if (tab.page === 'tasks') return <TasksPane status={tapdStatus} board={board} projects={projects} prefs={prefs} compact={narrowSplit || layout.splitDirection !== 'none'} />
      if (tab.page === 'reports') return <ReportsPane prefs={prefs} />
      if (tab.page === 'knowledge') return <KnowledgePane projects={projects} />
      return <BookmarksPane links={prefs?.quickLinks} />
    }
    if (tab.kind === 'file' || tab.kind === 'diff') {
      return <FileInspectorView key={tab.id} kind={tab.kind} projectId={tab.projectId} path={tab.path} commitHash={tab.kind === 'diff' ? tab.commitHash : undefined} />
    }
    if (tab.kind === 'changes') {
      return <AllChangesView key={tab.id} projectId={tab.projectId} />
    }
    if (tab.kind === 'terminal') {
      return <TerminalTabView key={tab.id} kind="terminal" id={tab.shellId} active={paneActive && !settingsOpen} />
    }
    if (tab.kind === 'run') {
      return <TerminalTabView key={tab.id} kind="run" id={tab.runId} active={paneActive && !settingsOpen} />
    }
    if (tab.kind === 'chat') {
      return <ChatTabView key={tab.id} chatId={tab.chatId} projectId={tab.projectId} active={paneActive && !settingsOpen} />
    }
    if (tab.kind === 'multica') {
      return <MulticaWebPage active={paneActive && !settingsOpen} />
    }
    return <ApifoxWebPage active={paneActive && !settingsOpen} />
  }

  const renderEmptyWorktree = (paneId: PaneId) => {
    if (!project) {
      return (
        <div className="orca-empty-stage">
          <div className="orca-empty-title">
            当前分屏还没有打开标签页
            <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
              从左侧选择总览、任务或任意项目工作树开始工作
            </span>
          </div>
          <div className="orca-empty-grid">
            <button type="button" className="orca-empty-card" onClick={() => openHomePage('home')}>
              <span>⊞</span>
              <span>打开总览</span>
            </button>
            <button type="button" className="orca-empty-card" onClick={() => openHomePage('tasks')}>
              <span>☑</span>
              <span>打开任务</span>
            </button>
          </div>
        </div>
      )
    }
    const wtKey = worktreePathKeyFromContextKey(activeContextKey)
    const wtLabel = wtKey ? wtKey.split('/').filter(Boolean).at(-1) : ''
    return (
      <div className="orca-empty-stage">
        <div className="orca-empty-title">
          {project.name}
          {wtLabel && wtLabel !== project.id && <span className="muted mono"> / {wtLabel}</span>}
        </div>
        <div className="orca-empty-grid">
          <button type="button" className="orca-empty-card" title="聊天（Ctrl+Shift+T）" onClick={() => void openAgentChat(project.id, 'cursor', paneId)}>
            <span>✦</span>
            <span>聊天</span>
          </button>
          <button type="button" className="orca-empty-card" onClick={() => void openInteractiveShell(project.id)}>
            <span className="mono">&gt;_</span>
            <span>新建终端</span>
          </button>
          <button type="button" className="orca-empty-card" onClick={() => openTab({ kind: 'multica', title: 'Multica' }, paneId)}>
            <span>◈</span>
            <span>打开 Multica</span>
          </button>
          <button type="button" className="orca-empty-card" onClick={() => openTab({ kind: 'apifox', title: 'Apifox 接口' }, paneId)}>
            <span>⚡</span>
            <span>打开 Apifox</span>
          </button>
          <button type="button" className="orca-empty-card" title="新建任务（Ctrl+N）" onClick={() => setNewTaskOpen(true)}>
            <span>＋</span>
            <span>新建任务</span>
          </button>
          <button type="button" className="orca-empty-card" onClick={() => openAllChanges(project.id, paneId)}>
            <span>⊞</span>
            <span>All Changes</span>
          </button>
        </div>
        <div className="hint">常用入口、脚本与小程序发版已放在右侧「概览」栏</div>
      </div>
    )
  }

  const effectiveSplit = layout.splitDirection !== 'none' && !narrowSplit ? layout.splitDirection : 'none'
  const showPrimary = effectiveSplit !== 'none' || layout.focusedPaneId === 'primary' || layout.panes.secondary.tabIds.length === 0
  const showSecondary = effectiveSplit !== 'none' || (!showPrimary && layout.panes.secondary.tabIds.length > 0)

  const renderPane = (paneId: PaneId) => {
    const pane = layout.panes[paneId]
    const activeTab = pane.activeTabId ? layout.tabs[pane.activeTabId] : null
    const isFocused = layout.focusedPaneId === paneId
    const style =
      effectiveSplit !== 'none' && paneId === 'primary'
        ? { flex: `0 0 ${(layout.splitRatio * 100).toFixed(2)}%` }
        : { flex: '1 1 0' }

    return (
      <section
        className={`orca-pane${effectiveSplit !== 'none' && isFocused ? ' focused' : ''}`}
        style={style}
        onMouseDown={() => focusPane(paneId)}
      >
        <div className="orca-tabbar">
          <div className="orca-tabs-scroll" role="tablist">
            {pane.tabIds.map((id) => {
              const tab = layout.tabs[id]
              if (!tab) return null
              const on = id === pane.activeTabId
              const displayTitle = tab.kind === 'terminal' ? (shells.names[tab.shellId] ?? shells.sessions[tab.shellId]?.title ?? tab.title) : tab.title
              return (
                <div
                  key={id}
                  className={`orca-tab${on ? ' active' : ''}`}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault()
                      void handleCloseTab(tab)
                    }
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={on}
                    className="orca-tab-select"
                    title={tab.kind === 'file' || tab.kind === 'diff' ? tab.path : displayTitle}
                    onClick={() => activateTab(paneId, id)}
                  >
                    <span className="orca-tab-icon" aria-hidden="true">{tabBadge(tab)}</span>
                    <span className="ellipsis">{displayTitle}</span>
                  </button>
                  <button
                    type="button"
                    className="orca-tab-act"
                    title="移到另一栏 / 左右分屏"
                    aria-label="移到另一栏"
                    onClick={(e) => {
                      e.stopPropagation()
                      moveTabToOtherPane(id)
                    }}
                  >
                    ⇄
                  </button>
                  <button
                    type="button"
                    className="orca-tab-act"
                    title="关闭 Tab（Ctrl+W）"
                    aria-label={`关闭 ${displayTitle}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleCloseTab(tab)
                    }}
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>

          <div className="orca-tabbar-actions pane-add-wrap">
            <button
              type="button"
              className="icon-btn"
              title="新建 Tab"
              aria-expanded={addMenuPane === paneId}
              onClick={() => setAddMenuPane((prev) => (prev === paneId ? null : paneId))}
            >
              ＋
            </button>
            {addMenuPane === paneId && (
              <div className="orca-add-menu" role="menu">
                <button
                  type="button"
                  className="orca-menu-item"
                  title="聊天（Ctrl+Shift+T）"
                  onClick={() => {
                    setAddMenuPane(null)
                    if (project) void openAgentChat(project.id, 'cursor', paneId)
                    else useUi.getState().setAssistantOpen(true)
                  }}
                >
                  <span>✦</span>
                  <span>聊天</span>
                  <span className="spacer" />
                  <kbd className="mono muted" style={{ fontSize: 11 }}>Ctrl+Shift+T</kbd>
                </button>
                <button type="button" className="orca-menu-item" onClick={() => { setAddMenuPane(null); void openInteractiveShell(project?.id ?? null) }}>
                  <span className="mono">&gt;_</span>
                  <span>新建终端</span>
                </button>
                <button type="button" className="orca-menu-item" onClick={() => { setAddMenuPane(null); openTab({ kind: 'multica', title: 'Multica' }, paneId) }}>
                  <span>◈</span>
                  <span>Multica</span>
                </button>
                <button type="button" className="orca-menu-item" onClick={() => { setAddMenuPane(null); openTab({ kind: 'apifox', title: 'Apifox 接口' }, paneId) }}>
                  <span>⚡</span>
                  <span>Apifox 接口</span>
                </button>
                <button type="button" className="orca-menu-item" title="新建任务（Ctrl+N）" onClick={() => { setAddMenuPane(null); setNewTaskOpen(true) }}>
                  <span>＋</span>
                  <span>新建任务</span>
                  <span className="spacer" />
                  <kbd className="mono muted" style={{ fontSize: 11 }}>Ctrl+N</kbd>
                </button>
                <button type="button" className="orca-menu-item" onClick={() => { setAddMenuPane(null); openHomePage('tasks') }}>
                  <span>☑</span>
                  <span>任务中心</span>
                </button>
                {project && (
                  <button type="button" className="orca-menu-item" onClick={() => { setAddMenuPane(null); openAllChanges(project.id, paneId) }}>
                    <span>⊞</span>
                    <span>All Changes</span>
                  </button>
                )}
              </div>
            )}
            {paneId === 'primary' ? (
              <>
                <button
                  type="button"
                  className={`icon-btn${layout.splitDirection === 'row' ? ' active' : ''}`}
                  title="左右分屏（Ctrl+Shift+D）"
                  onClick={() => setSplitDirection(layout.splitDirection === 'row' ? 'none' : 'row')}
                >
                  ◫
                </button>
                <button
                  type="button"
                  className={`icon-btn${layout.splitDirection === 'col' ? ' active' : ''}`}
                  title="上下分屏"
                  onClick={() => setSplitDirection(layout.splitDirection === 'col' ? 'none' : 'col')}
                >
                  ⬓
                </button>
              </>
            ) : (
              <button
                type="button"
                className="icon-btn"
                title="收起分屏"
                onClick={() => setSplitDirection('none')}
              >
                ⤢
              </button>
            )}
          </div>
        </div>

        <div className="orca-pane-body">
          {activeTab ? renderTabContent(activeTab, true) : renderEmptyWorktree(paneId)}
        </div>
      </section>
    )
  }

  return (
    <main className="main main-orca">
      {settingsOpen && (
        <div className="settings-layer orca-settings-layer">
          <Settings
            prefs={prefs}
            registry={registry}
            registryError={registryError}
            tapdStatus={tapdStatus}
            apifoxStatus={apifoxStatus}
            cnbStatus={cnbStatus}
            board={board.data}
          />
        </div>
      )}
      <div className="main-body" inert={settingsOpen || undefined}>
        <div className={`orca-panes${effectiveSplit !== 'none' ? ` split ${effectiveSplit}` : ''}`} ref={panesRef}>
          {showPrimary && renderPane('primary')}
          {effectiveSplit !== 'none' && (
            <div className="orca-split-handle" title="拖动调整分屏比例" onPointerDown={startSplitResize} />
          )}
          {showSecondary && renderPane('secondary')}
        </div>
        {showContextDrawer && project && (
          <ContextDrawer project={project} repoStatus={status?.[project.id]} prefs={prefs} />
        )}
      </div>
      {newTaskOpen && (
        <div
          className="modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label="新建任务"
          onClick={closeNewTask}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="task-detail-head">
              <h2>新建任务</h2>
              <span className="spacer" />
              <button type="button" className="icon-btn" title="关闭" disabled={newTaskBusy} onClick={closeNewTask}>
                ×
              </button>
            </div>
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                void submitNewTask(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeNewTask()
                else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submitNewTask(true)
                }
              }}
            >
              <label>
                <span>任务标题</span>
                <input
                  autoFocus
                  placeholder="输入任务标题"
                  value={newTaskTitle}
                  disabled={newTaskBusy}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                />
              </label>
              <label>
                <span>补充说明（可选）</span>
                <textarea
                  rows={3}
                  placeholder="补充背景、需求点或注意事项"
                  value={newTaskNote}
                  disabled={newTaskBusy}
                  onChange={(e) => setNewTaskNote(e.target.value)}
                />
              </label>
              <div className="button-row">
                <button type="submit" className="btn btn-primary" disabled={newTaskBusy || !newTaskTitle.trim()}>
                  {newTaskBusy ? '创建中…' : '创建'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={newTaskBusy || !newTaskTitle.trim()}
                  title="创建并查看（Ctrl+Enter）"
                  onClick={() => void submitNewTask(true)}
                >
                  创建并查看
                </button>
                <button type="button" className="btn btn-ghost" disabled={newTaskBusy} onClick={closeNewTask}>
                  取消
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}