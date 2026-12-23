import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { StatusMap } from '../../../shared/ipc'
import type { GitWorktree, Prefs, Project, ShellSession } from '../../../shared/types'
import { dirsMatch } from '../../../shared/aiTerminal'
import { workspaceContextKey } from '../../../shared/workbenchLayout'
import { api, unwrap } from '../api'
import { healthOf, TYPE_LABELS, TYPE_ORDER } from '../format'
import { openInteractiveShell } from '../openShell'
import { openWith, selectWorktree, useWorktrees } from '../queries'
import { useRuns } from '../stores/runs'
import { useShells } from '../stores/shells'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import {
  IconBookmarks,
  IconBranch,
  IconKnowledge,
  IconMultica,
  IconOverview,
  IconPlus,
  IconReports,
  IconSearch,
  IconSettings,
  IconTasks,
  IconTerminal
} from './Icons'
import { ProjectWorktreeManager } from './ProjectWorktreeManager'
import { StatusDot } from './StatusDot'

const EXPANDED_REPOS_KEY = 'wb.expandedRepos'
const SIDEBAR_WIDTH_KEY = 'wb.sidebarWidth'
const DEFAULT_SIDEBAR_WIDTH = 236
const MIN_SIDEBAR_WIDTH = 188
const MAX_SIDEBAR_WIDTH = 420

function clampSidebarWidth(value: number): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(value)))
}

function loadSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    return Number.isFinite(saved) && saved >= MIN_SIDEBAR_WIDTH ? clampSidebarWidth(saved) : DEFAULT_SIDEBAR_WIDTH
  } catch {
    return DEFAULT_SIDEBAR_WIDTH
  }
}

function loadExpandedRepos(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_REPOS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? new Set(parsed.filter((item): item is string => typeof item === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveExpandedRepos(ids: Set<string>): void {
  try {
    localStorage.setItem(EXPANDED_REPOS_KEY, JSON.stringify([...ids]))
  } catch {
    // ignore storage errors
  }
}

function worktreeLabel(wt: GitWorktree, repoPath: string): string {
  if (wt.branch) return wt.branch
  if (wt.detached) return 'HEAD (游离)'
  const normalized = wt.path.replace(/[\\/]+$/, '')
  const parts = normalized.split(/[\\/]/)
  return parts[parts.length - 1] || (dirsMatch(wt.path, repoPath) ? '主仓库' : wt.path)
}

interface Props {
  projects: Project[]
  status?: StatusMap
  prefs?: Prefs
  taskCount?: number
}

export function ProjectList({ projects, status, prefs, taskCount }: Props) {
  const search = useUi((s) => s.search)
  const setSearch = useUi((s) => s.setSearch)
  const projectId = useUi((s) => s.projectId)
  const activeContextKey = useUi((s) => s.activeContextKey)
  const layouts = useUi((s) => s.layouts)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const openHomePage = useUi((s) => s.openHomePage)
  const openTab = useUi((s) => s.openTab)
  const toggleSettings = useUi((s) => s.toggleSettings)
  const sessions = useRuns((s) => s.sessions)
  const shells = useShells((s) => s.sessions)
  const [expandedRepos, setExpandedRepos] = useState<Set<string>>(loadExpandedRepos)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreOpen) return
    const onDown = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [moreOpen])

  const runningProjects = useMemo(
    () => new Set(Object.values(sessions).filter((s) => s.status === 'running').map((s) => s.projectId)),
    [sessions]
  )

  const groups = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    const matched = projects.filter(
      (p) => !keyword || p.name.toLowerCase().includes(keyword) || p.repoPath.toLowerCase().includes(keyword)
    )
    const pinned = matched.filter((p) => prefs?.repos[p.id]?.pinned)
    const rest = matched.filter((p) => !prefs?.repos[p.id]?.pinned)
    return [
      { key: 'pinned', label: '★ 置顶', items: pinned },
      ...TYPE_ORDER.map((t) => ({ key: t, label: TYPE_LABELS[t], items: rest.filter((p) => p.type === t) }))
    ].filter((g) => g.items.length > 0)
  }, [projects, prefs, search])

  const collapsed = useUi((s) => s.sidebarCollapsed)
  const asideRef = useRef<HTMLElement>(null)
  const [sidebarWidth, setSidebarWidth] = useState(loadSidebarWidth)
  const widthRef = useRef(sidebarWidth)
  widthRef.current = sidebarWidth

  useEffect(() => {
    const app = asideRef.current?.closest('.app') as HTMLElement | null
    if (!app) return
    if (collapsed) app.style.setProperty('--sidebar-width', '0px')
    else app.style.setProperty('--sidebar-width', `${sidebarWidth}px`)
  }, [collapsed, sidebarWidth])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startW = widthRef.current
    const onMove = (ev: PointerEvent) => {
      const next = clampSidebarWidth(startW + (ev.clientX - startX))
      widthRef.current = next
      setSidebarWidth(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try {
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(widthRef.current))
      } catch {
        // ignore storage errors
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const resetWidth = () => {
    widthRef.current = DEFAULT_SIDEBAR_WIDTH
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
    try {
      localStorage.removeItem(SIDEBAR_WIDTH_KEY)
    } catch {
      // ignore storage errors
    }
  }

  const toggleExpand = (id: string) => {
    setExpandedRepos((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      saveExpandedRepos(next)
      return next
    })
  }

  const homeLayout = layouts.home
  const homeActiveTab =
    activeContextKey === 'home' && homeLayout
      ? homeLayout.tabs[homeLayout.panes[homeLayout.focusedPaneId].activeTabId ?? '']
      : null
  const isOverviewActive = !settingsOpen && activeContextKey === 'home' && homeActiveTab?.kind === 'page' && homeActiveTab.page === 'home'
  const isTasksActive = !settingsOpen && activeContextKey === 'home' && homeActiveTab?.kind === 'page' && homeActiveTab.page === 'tasks'
  const isMulticaActive = !settingsOpen && activeContextKey === 'home' && homeActiveTab?.kind === 'multica'

  if (collapsed) return <aside ref={asideRef} className="sidebar collapsed" hidden />

  return (
    <aside ref={asideRef} className="sidebar orca-sidebar" aria-label="主导航与工作区">
      <div
        className="sidebar-resizer"
        title="左右拖动调整左栏宽度（双击恢复默认）"
        onPointerDown={startResize}
        onDoubleClick={resetWidth}
      />

      {/* 顶部高频入口 */}
      <nav className="orca-side-top" aria-label="常用页面">
        <button
          type="button"
          className={`orca-nav-row${isOverviewActive ? ' active' : ''}`}
          onClick={() => openHomePage('home')}
        >
          <IconOverview size={15} />
          <span>总览</span>
        </button>
        <button
          type="button"
          className={`orca-nav-row${isTasksActive ? ' active' : ''}`}
          onClick={() => openHomePage('tasks')}
        >
          <IconTasks size={15} />
          <span>任务</span>
          {taskCount !== undefined && taskCount > 0 && (
            <span className="orca-nav-badge tnum">{taskCount > 99 ? '99+' : taskCount}</span>
          )}
        </button>
        <button
          type="button"
          className={`orca-nav-row${isMulticaActive ? ' active' : ''}`}
          onClick={() => openTab({ kind: 'multica', title: 'Multica' }, undefined, 'home')}
        >
          <IconMultica size={15} />
          <span>Multica</span>
        </button>
      </nav>

      {/* 工作区筛选 */}
      <div className="sidebar-head orca-side-search">
        <div className="sidebar-search-wrap">
          <IconSearch size={13} className="sidebar-search-icon" />
          <input
            className="search"
            placeholder="筛选项目 / 路径"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* 中部项目与工作树树 */}
      <div className="project-groups">
        {groups.map((g) => (
          <section key={g.key}>
            <h3 className="group-title">
              <span>{g.label}</span>
              <span className="group-count tnum">{g.items.length}</span>
            </h3>
            {g.items.map((p) => (
              <ProjectTreeItem
                key={p.id}
                project={p}
                selected={p.id === projectId && !settingsOpen}
                expanded={expandedRepos.has(p.id)}
                onToggleExpand={() => toggleExpand(p.id)}
                repoStatus={status?.[p.id]}
                prefs={prefs}
                shells={shells}
                hasRunningScript={runningProjects.has(p.id)}
              />
            ))}
          </section>
        ))}
        {groups.length === 0 && <p className="hint">没有匹配的项目</p>}
      </div>

      {/* 底部固定区：新增项目 / 更多（汇报·知识·收藏） / 设置 */}
      <div className="orca-side-bottom" ref={moreRef}>
        <button
          type="button"
          className="orca-bottom-add"
          onClick={() => useUi.getState().openProjectEditor({ mode: 'add' })}
        >
          <IconPlus size={14} />
          <span>新增项目</span>
        </button>
        <button
          type="button"
          className={`icon-btn${moreOpen ? ' active' : ''}`}
          title="更多（汇报 / 知识 / 收藏）"
          aria-label="更多"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        >
          ⋯
        </button>
        <button
          type="button"
          className={`icon-btn${settingsOpen ? ' active' : ''}`}
          title="设置（Ctrl+,）"
          aria-label="设置"
          onClick={toggleSettings}
        >
          <IconSettings size={15} />
        </button>
        {moreOpen && (
          <div className="orca-more-menu" role="menu">
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); openHomePage('reports') }}>
              <IconReports size={14} />
              <span>汇报</span>
            </button>
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); openHomePage('knowledge') }}>
              <IconKnowledge size={14} />
              <span>知识</span>
            </button>
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); openHomePage('bookmarks') }}>
              <IconBookmarks size={14} />
              <span>收藏</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}

function ProjectTreeItem({
  project: p,
  selected,
  expanded,
  onToggleExpand,
  repoStatus,
  prefs,
  shells,
  hasRunningScript
}: {
  project: Project
  selected: boolean
  expanded: boolean
  onToggleExpand(): void
  repoStatus?: StatusMap[string]
  prefs?: Prefs
  shells: Record<string, ShellSession>
  hasRunningScript: boolean
}) {
  const qc = useQueryClient()
  const switchContext = useUi((s) => s.switchContext)
  const setLogTab = useUi((s) => s.setLogTab)

  const worktreesQuery = useWorktrees(p.id, p.available && (expanded || selected))
  const overviewQuery = useQuery({
    queryKey: ['projectWorktreeOverview', p.id],
    queryFn: () => unwrap(api.git.worktreeOverview(p.id)),
    enabled: p.available && expanded,
    staleTime: 15_000,
    retry: false
  })
  const [wtMenuPath, setWtMenuPath] = useState<string | null>(null)
  const [wtManagerOpen, setWtManagerOpen] = useState(false)
  const menuWrapRef = useRef<HTMLDivElement>(null)
  const worktrees = (worktreesQuery.data ?? []).filter((wt) => !wt.bare)
  const overviewByPath = useMemo(() => {
    const map = new Map<string, NonNullable<typeof overviewQuery.data>['trees'][number]>()
    for (const row of overviewQuery.data?.trees ?? []) map.set(row.path, row)
    return map
  }, [overviewQuery.data])
  const activeDir = prefs?.repos[p.id]?.worktreePath || p.repoPath
  const ai = Object.values(shells).find((session) => session.status === 'running' && session.ai && dirsMatch(session.cwd, activeDir))
  const showChildren = expanded && p.available

  useEffect(() => {
    if (!wtMenuPath) return
    const onDown = (ev: PointerEvent) => {
      if (!(ev.target instanceof Element) || !ev.target.closest('.orca-wt-menu, .wt-tree-more')) {
        setWtMenuPath(null)
      }
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [wtMenuPath])

  const switchToWorktree = async (wt: GitWorktree) => {
    const key = workspaceContextKey(p.id, wt.path)
    switchContext(key, p.id, wt.path)
    const nextPath = dirsMatch(wt.path, p.repoPath) ? null : wt.path
    if (!dirsMatch(activeDir, wt.path)) {
      try {
        await selectWorktree(qc, p.id, nextPath)
      } catch (error) {
        toast.error(error, '切换工作树失败')
      }
    }
  }

  const openTerminalInDir = async (dir: string, wt?: GitWorktree) => {
    if (wt) await switchToWorktree(wt)
    else switchContext(workspaceContextKey(p.id, dir), p.id, dir)
    await openInteractiveShell(p.id)
  }

  return (
    <div className={`project-tree-node${showChildren ? ' expanded' : ''}`}>
      <div className="project-row-wrap">
        {p.available ? (
          <button
            type="button"
            className="project-expand-btn"
            aria-label={expanded ? `收起 ${p.name} 的工作树` : `展开 ${p.name} 的工作树`}
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation()
              onToggleExpand()
            }}
          >
            {expanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className="project-expand-spacer" />
        )}
        <button
          type="button"
          className={`project-item${selected ? ' selected' : ''}${p.available ? '' : ' muted'}`}
          title={p.available ? p.repoPath : `${p.repoPath}（${p.unavailableReason}）`}
          onClick={() => switchContext(workspaceContextKey(p.id, activeDir), p.id, activeDir)}
          onDoubleClick={() => p.available && openWith(p.id, prefs?.repos[p.id]?.defaultOpener ?? 'cursor')}
        >
          <span className="project-name">{p.name}</span>
          {worktrees.length > 1 && <span className="wt-count-badge tnum">{worktrees.length}</span>}
          {ai && (
            <span
              className="running-mark"
              title={`${ai.title} 正在运行`}
              onClick={(event) => {
                event.stopPropagation()
                setLogTab({ kind: 'shell', id: ai.id })
              }}
            >
              AI
            </span>
          )}
          {hasRunningScript && <span className="running-mark" title="有脚本运行中">▶</span>}
          <StatusDot health={healthOf(p, repoStatus)} />
        </button>
        {p.available && (
          <>
            <button
              type="button"
              className="wt-tree-term proj-quick-term"
              title={`管理「${p.name}」的工作树`}
              aria-label={`管理 ${p.name} 的工作树`}
              onClick={(e) => {
                e.stopPropagation()
                setWtManagerOpen(true)
              }}
            >
              <IconPlus size={12} />
            </button>
            <button
              type="button"
              className="wt-tree-term proj-quick-term"
              title={`在「${p.name}」新建终端 Tab`}
              aria-label={`在 ${p.name} 新建终端`}
              onClick={(e) => {
                e.stopPropagation()
                void openTerminalInDir(activeDir)
              }}
            >
              <IconTerminal size={12} />
            </button>
          </>
        )}
      </div>

      {showChildren && (
        <div className="wt-tree-list" role="group" aria-label={`${p.name} 的工作树`} ref={menuWrapRef}>
          {worktreesQuery.isPending && <div className="wt-tree-note hint">读取工作树…</div>}
          {worktreesQuery.isError && <div className="wt-tree-note error-text">读取失败</div>}
          {worktrees.map((wt) => {
            const isActive = selected && dirsMatch(wt.path, activeDir)
            const isMain = dirsMatch(wt.path, p.repoPath)
            const info = overviewByPath.get(wt.path)
            const wtAi = Object.values(shells).find(
              (session) => session.status === 'running' && session.ai && dirsMatch(session.cwd, wt.path)
            )
            const label = worktreeLabel(wt, p.repoPath)
            const menuOpen = wtMenuPath === wt.path
            return (
              <div key={wt.path} className={`wt-tree-row${isActive ? ' active' : ''}`}>
                <button
                  type="button"
                  className="wt-tree-select"
                  title={`${wt.path}${isActive ? '（当前活跃）' : '（点击切换）'}`}
                  onClick={() => void switchToWorktree(wt)}
                >
                  <IconBranch size={12} className="wt-tree-icon" />
                  <span className="ellipsis wt-tree-label">{label}</span>
                  {isMain && worktrees.length > 1 && <span className="wt-main-tag">主</span>}
                  {info && !info.available && <span className="wt-status-pill bad">失效</span>}
                  {info && info.available && (info.changes ?? 0) > 0 && (
                    <span className="wt-status-pill dirty tnum" title={`${info.changes} 处未提交改动`}>
                      {info.changes}
                    </span>
                  )}
                  {info && info.available && ((info.ahead ?? 0) > 0 || (info.behind ?? 0) > 0) && (
                    <span className="wt-status-pill sync tnum" title={`领先 ${info.ahead ?? 0} / 落后 ${info.behind ?? 0}`}>
                      {(info.ahead ?? 0) > 0 ? `↑${info.ahead}` : ''}
                      {(info.behind ?? 0) > 0 ? `↓${info.behind}` : ''}
                    </span>
                  )}
                  {wtAi && (
                    <span
                      className="running-mark"
                      title={`${wtAi.title} 正在这个工作树`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setLogTab({ kind: 'shell', id: wtAi.id })
                      }}
                    >
                      AI
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="wt-tree-term"
                  title={`在「${label}」新建终端 Tab`}
                  onClick={(e) => {
                    e.stopPropagation()
                    void openTerminalInDir(wt.path, wt)
                  }}
                >
                  <IconTerminal size={12} />
                </button>
                <button
                  type="button"
                  className={`wt-tree-term wt-tree-more${menuOpen ? ' active' : ''}`}
                  title="更多工作树操作"
                  aria-label="更多工作树操作"
                  onClick={(e) => {
                    e.stopPropagation()
                    setWtMenuPath(menuOpen ? null : wt.path)
                  }}
                >
                  ⋯
                </button>
                {menuOpen && (
                  <div className="orca-wt-menu" role="menu">
                    <button
                      type="button"
                      className="orca-menu-item"
                      onClick={() => {
                        setWtMenuPath(null)
                        void openTerminalInDir(wt.path, wt)
                      }}
                    >
                      新建终端
                    </button>
                    <button
                      type="button"
                      className="orca-menu-item"
                      disabled={info ? !info.available : false}
                      onClick={() => {
                        setWtMenuPath(null)
                        void api.git.openWorktree(p.id, wt.path)
                      }}
                    >
                      打开目录
                    </button>
                    <button
                      type="button"
                      className="orca-menu-item"
                      disabled={info ? !info.available : false}
                      onClick={() => {
                        setWtMenuPath(null)
                        void (async () => {
                          await switchToWorktree(wt)
                          openWith(p.id, 'cursor')
                        })()
                      }}
                    >
                      在 Cursor 打开
                    </button>
                    <button
                      type="button"
                      className="orca-menu-item"
                      onClick={() => {
                        setWtMenuPath(null)
                        setWtManagerOpen(true)
                      }}
                    >
                      管理 / 移除…
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {wtManagerOpen && (
        <div
          className="modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label={`${p.name} 工作树管理`}
          onClick={() => setWtManagerOpen(false)}
        >
          <div className="modal wt-modal" onClick={(e) => e.stopPropagation()}>
            <div className="task-detail-head">
              <h2>工作树管理 · {p.name}</h2>
              <span className="spacer" />
              <button type="button" className="icon-btn" title="关闭" onClick={() => setWtManagerOpen(false)}>
                ×
              </button>
            </div>
            <div className="wt-modal-body">
              <ProjectWorktreeManager project={p} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}