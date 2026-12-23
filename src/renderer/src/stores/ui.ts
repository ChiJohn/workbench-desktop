import { create } from 'zustand'
import type { ReportKind } from '../../../shared/types'
import { COMPANY_APIFOX_WEB_URL, type ApifoxApiRef } from '../../../shared/apifoxWeb'
import { multicaIssueKeyFromUrl } from '../../../shared/multicaWeb'
import type { SettingsJumpTarget } from '../../../shared/settingsCatalog'
import {
  activateTabInLayout,
  clampSplitRatio,
  cleanupMissingProjectLayouts,
  closeTabInLayout,
  cycleTabInPane,
  emptyContextLayout,
  ensureContext,
  findTabContext,
  loadPersistedLayouts,
  moveTabToOtherPaneInLayout,
  openTabInLayout,
  PAGE_TITLES,
  projectIdFromContextKey,
  serializeLayouts,
  setSplitInLayout,
  WORKBENCH_LAYOUTS_STORAGE_KEY,
  workspaceContextKey,
  type ContextLayout,
  type NewWorkbenchTab,
  type PaneId,
  type SplitDirection,
  type WorkbenchContextKey,
  type WorkbenchPageId
} from '../../../shared/workbenchLayout'
import {
  closeMulticaWorkspace,
  closeSettings,
  multicaEntryBack,
  openSettings,
  toggleSettings,
  type WorkspaceId
} from '../../../shared/workspaceNav'
import { applyTheme, loadTheme, nextTheme, type UiTheme } from '../theme'
import { readTerminalDock, type LogDock } from '../terminalPanel'

export type { LogDock } from '../terminalPanel'
export type ContextTab = 'overview' | 'files' | 'changes'
export interface InspectorTab {
  key: string
  kind: 'file' | 'diff'
  projectId: string
  path: string
}

export function inspectorKey(kind: 'file' | 'diff', projectId: string, path: string): string {
  return `${kind}:${projectId}:${path}`
}

interface UiState {
  // --- Orca 风格统一上下文、Tab 与分屏 ---
  activeContextKey: WorkbenchContextKey
  layouts: Record<WorkbenchContextKey, ContextLayout>
  detachedShellId: string | null
  lastFocusedShellByContext: Partial<Record<WorkbenchContextKey, string>>
  /** 项目最近激活的工作树路径，供 focusProject(id) 在未显式传路径时复用 */
  activeWorktreeByProject: Record<string, string>
  switchContext(key: WorkbenchContextKey, projectId?: string | null, worktreePath?: string | null): void
  openTab(spec: NewWorkbenchTab, targetPane?: PaneId, contextKey?: WorkbenchContextKey): void
  openHomePage(page: WorkbenchPageId): void
  openAllChanges(projectId: string, targetPane?: PaneId): void
  activateTab(paneId: PaneId, tabId: string): void
  closeTab(tabId: string, contextKey?: WorkbenchContextKey): void
  focusPane(paneId: PaneId): void
  setSplitDirection(direction: SplitDirection): void
  setSplitRatio(ratio: number): void
  moveTabToOtherPane(tabId: string): void
  cycleActiveTab(step: 1 | -1): void
  setDetachedShellId(id: string | null): void
  recordFocusedShell(shellId: string, contextKey?: WorkbenchContextKey): void
  cleanupMissingProjects(validProjectIds: string[]): void

  // --- 兼容字段（逐步收敛） ---
  projectId: string | null
  workspace: WorkspaceId | null
  openedWorkspaces: WorkspaceId[]
  settingsOpen: boolean
  settingsTarget: (SettingsJumpTarget & { nonce: number }) | null
  search: string
  logOpen: boolean
  logDock: LogDock
  prevLogDock: Exclude<LogDock, 'maximized'>
  terminalDetached: boolean
  setTerminalDetached(detached: boolean): void
  mainTerminalTarget: { projectId: string | null; shellId: string | null } | null
  setMainTerminalTarget(target: { projectId: string | null; shellId: string | null } | null): void
  logTab: { kind: 'run' | 'shell'; id: string } | null
  lastShellId: string | null
  taskKey: string | null
  taskTab: 'tapd' | 'local'
  localTaskTarget: { id: string } | null
  todoTarget: { id: string } | null
  issueId: string | null
  returnWorkspace: WorkspaceId | null
  dismissedIssueId: string | null
  multicaUrl: string | null
  multicaNav: number
  apifoxUrl: string
  apifoxNav: number
  apifoxPageUrl: string
  apifoxTitle: string
  apifoxApi: ApifoxApiRef | null
  openWorkspace(id: WorkspaceId): void
  toggleWorkspace(id: WorkspaceId): void
  closeWorkspace(): void
  focusProject(id: string, worktreePath?: string | null): void
  clickProject(id: string, worktreePath?: string | null): void
  showOverview(): void
  clearProject(): void
  openSettings(target?: SettingsJumpTarget): void
  clearSettingsTarget(): void
  closeSettings(): void
  toggleSettings(): void
  escapeWorkspace(): void
  setSearch(search: string): void
  setLogOpen(open: boolean): void
  setLogDock(dock: LogDock): void
  setLogTab(tab: { kind: 'run' | 'shell'; id: string } | null): void
  setTaskKey(key: string | null): void
  setTaskTab(tab: 'tapd' | 'local'): void
  openLocalTask(id: string): void
  focusTodo(id: string): void
  setIssueId(id: string | null): void
  dismissIssuePanel(): void
  showIssuePanel(): void
  closeMultica(): void
  openIssue(identifier: string, url?: string): void
  openMultica(url?: string): void
  openApifox(url?: string): void
  closeApifox(): void
  setApifoxPage(url: string, title: string): void
  setApifoxApi(api: ApifoxApiRef | null): void
  deposit: { task: string; title: string; project: string } | null
  offerDeposit(deposit: { task: string; title: string; project: string }): void
  clearDeposit(): void
  projectEditor: { mode: 'add'; name?: string; repoPath?: string } | { mode: 'edit'; id: string } | null
  openProjectEditor(editor: { mode: 'add'; name?: string; repoPath?: string } | { mode: 'edit'; id: string }): void
  closeProjectEditor(): void
  dispatchDraft: { tapdKey: string; title?: string } | null
  setDispatchDraft(draft: { tapdKey: string; title?: string }): void
  clearDispatchDraft(): void
  reportDraft: { kind: ReportKind; notes?: string } | null
  setReportDraft(draft: { kind: ReportKind; notes?: string }): void
  clearReportDraft(): void
  collapsedCards: Record<string, boolean>
  toggleCard(key: string, defaultOpen?: boolean): void
  sidebarCollapsed: boolean
  toggleSidebar(): void
  assistantOpen: boolean
  setAssistantOpen(open: boolean): void
  toggleAssistant(): void
  stickyOpen: boolean
  setStickyOpen(open: boolean): void
  toggleSticky(): void
  commandOpen: boolean
  setCommandOpen(commandOpen: boolean): void
  vaultSearchOpen: boolean
  setVaultSearchOpen(vaultSearchOpen: boolean): void
  workspaceFullscreen: boolean
  toggleWorkspaceFullscreen(): void
  contextTab: ContextTab | null
  lastContextTab: ContextTab
  setContextTab(tab: ContextTab | null): void
  toggleContextTab(tab: ContextTab): void
  toggleContextDrawer(): void
  inspectorTabs: InspectorTab[]
  activeInspectorKey: string | null
  openInspector(kind: 'file' | 'diff', projectId: string, path: string, commitHash?: string): void
  closeInspectorTab(key: string): void
  setActiveInspector(key: string | null): void
  theme: UiTheme
  setTheme(theme: UiTheme): void
  cycleTheme(): void
}

const COLLAPSED_STORAGE_KEY = 'wb.collapsedCards'
const SIDEBAR_STORAGE_KEY = 'wb.sidebarCollapsed'
const LOG_DOCK_STORAGE_KEY = 'wb.logDock'
const CONTEXT_TAB_STORAGE_KEY = 'wb.contextTab'

let saveLayoutsTimer: ReturnType<typeof setTimeout> | null = null
function schedulePersistLayouts(activeContextKey: WorkbenchContextKey, layouts: Record<WorkbenchContextKey, ContextLayout>) {
  if (saveLayoutsTimer) clearTimeout(saveLayoutsTimer)
  saveLayoutsTimer = setTimeout(() => {
    try {
      const payload = serializeLayouts(activeContextKey, layouts)
      localStorage.setItem(WORKBENCH_LAYOUTS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // ignore storage quota errors
    }
  }, 150)
}

function loadInitialPersisted() {
  try {
    return loadPersistedLayouts(localStorage.getItem(WORKBENCH_LAYOUTS_STORAGE_KEY))
  } catch {
    return loadPersistedLayouts(null)
  }
}

function loadContextTab(): ContextTab | null {
  try {
    const raw = localStorage.getItem(CONTEXT_TAB_STORAGE_KEY)
    if (raw === 'overview' || raw === 'files' || raw === 'changes') return raw
    if (raw === 'history') return 'changes'
    return 'overview'
  } catch {
    return 'overview'
  }
}

function saveContextTab(tab: ContextTab | null): void {
  try {
    if (tab) localStorage.setItem(CONTEXT_TAB_STORAGE_KEY, tab)
    else localStorage.removeItem(CONTEXT_TAB_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function loadLogDock(): LogDock {
  try {
    return readTerminalDock(localStorage.getItem(LOG_DOCK_STORAGE_KEY))
  } catch {
    return 'workspace'
  }
}

function loadCollapsedCards(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

function basename(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || p
}

function navFromLayouts(contextKey: WorkbenchContextKey, layouts: Record<WorkbenchContextKey, ContextLayout>) {
  const layout = ensureContext(layouts, contextKey)
  const focused = layout.panes[layout.focusedPaneId]
  const tab = focused.activeTabId ? layout.tabs[focused.activeTabId] : null
  const workspace: WorkspaceId | null =
    tab?.kind === 'multica'
      ? 'multica'
      : tab?.kind === 'apifox'
        ? 'apifox'
        : tab?.kind === 'page' && tab.page !== 'home'
          ? tab.page
          : null
  return {
    projectId: projectIdFromContextKey(contextKey),
    workspace
  }
}

const initialPersisted = loadInitialPersisted()
const initialLogDock = loadLogDock()
const initialContextTab = loadContextTab()

export const useUi = create<UiState>((set) => ({
  activeContextKey: initialPersisted.activeContextKey,
  layouts: initialPersisted.layouts,
  detachedShellId: null,
  lastFocusedShellByContext: {},
  activeWorktreeByProject: {},

  switchContext: (key, projectId, worktreePath) =>
    set((state) => {
      const nextLayouts = state.layouts[key]
        ? state.layouts
        : { ...state.layouts, [key]: emptyContextLayout(key) }
      const derived = navFromLayouts(key, nextLayouts)
      const nextProjectId = projectId !== undefined ? projectId : derived.projectId
      const nextWorktrees =
        nextProjectId && worktreePath
          ? { ...state.activeWorktreeByProject, [nextProjectId]: worktreePath }
          : state.activeWorktreeByProject
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        activeWorktreeByProject: nextWorktrees,
        projectId: nextProjectId,
        workspace: derived.workspace,
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  openTab: (spec, targetPane, contextKey) =>
    set((state) => {
      const key = contextKey ?? state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = openTabInLayout(current, spec, targetPane)
      const nextLayouts = { ...state.layouts, [key]: updated }
      const derived = navFromLayouts(key, nextLayouts)
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        projectId: derived.projectId,
        workspace: derived.workspace,
        settingsOpen: false,
        settingsTarget: null,
        ...(spec.kind === 'terminal'
          ? {
              lastShellId: spec.shellId,
              logTab: { kind: 'shell' as const, id: spec.shellId },
              lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [key]: spec.shellId }
            }
          : spec.kind === 'run'
            ? { logTab: { kind: 'run' as const, id: spec.runId } }
            : {})
      }
    }),

  openHomePage: (page) =>
    set((state) => {
      const key: WorkbenchContextKey = 'home'
      const current = ensureContext(state.layouts, key)
      const updated = openTabInLayout(current, { kind: 'page', page, title: PAGE_TITLES[page] })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        projectId: null,
        workspace: page === 'home' ? null : page,
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  openAllChanges: (projectId, targetPane) =>
    set((state) => {
      const key = state.activeContextKey === 'home'
        ? workspaceContextKey(projectId, state.activeWorktreeByProject[projectId] ?? projectId)
        : state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = openTabInLayout(current, { kind: 'changes', title: 'All Changes', projectId }, targetPane)
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        projectId: projectIdFromContextKey(key) ?? projectId,
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  activateTab: (paneId, tabId) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = activateTabInLayout(current, paneId, tabId)
      const nextLayouts = { ...state.layouts, [key]: updated }
      const tab = updated.tabs[tabId]
      const derived = navFromLayouts(key, nextLayouts)
      schedulePersistLayouts(key, nextLayouts)
      return {
        layouts: nextLayouts,
        workspace: derived.workspace,
        ...(tab?.kind === 'terminal'
          ? {
              lastShellId: tab.shellId,
              logTab: { kind: 'shell' as const, id: tab.shellId },
              lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [key]: tab.shellId }
            }
          : tab?.kind === 'run'
            ? { logTab: { kind: 'run' as const, id: tab.runId } }
            : {})
      }
    }),

  closeTab: (tabId, contextKey) =>
    set((state) => {
      const key = contextKey ?? state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = closeTabInLayout(current, key, tabId)
      const nextLayouts = { ...state.layouts, [key]: updated }
      const derived = navFromLayouts(state.activeContextKey, nextLayouts)
      schedulePersistLayouts(state.activeContextKey, nextLayouts)
      return {
        layouts: nextLayouts,
        workspace: derived.workspace
      }
    }),

  focusPane: (paneId) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      if (current.focusedPaneId === paneId) return state
      const updated = { ...current, focusedPaneId: paneId }
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts }
    }),

  setSplitDirection: (direction) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = setSplitInLayout(current, direction)
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts }
    }),

  setSplitRatio: (ratio) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const clamped = clampSplitRatio(ratio)
      if (current.splitRatio === clamped) return state
      const nextLayouts = { ...state.layouts, [key]: { ...current, splitRatio: clamped } }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts }
    }),

  moveTabToOtherPane: (tabId) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = moveTabToOtherPaneInLayout(current, tabId)
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts }
    }),

  cycleActiveTab: (step) =>
    set((state) => {
      const key = state.activeContextKey
      const current = ensureContext(state.layouts, key)
      const updated = cycleTabInPane(current, current.focusedPaneId, step)
      const nextLayouts = { ...state.layouts, [key]: updated }
      const activeId = updated.panes[updated.focusedPaneId].activeTabId
      const tab = activeId ? updated.tabs[activeId] : null
      schedulePersistLayouts(key, nextLayouts)
      return {
        layouts: nextLayouts,
        ...(tab?.kind === 'terminal'
          ? { lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [key]: tab.shellId } }
          : {})
      }
    }),

  setDetachedShellId: (detachedShellId) => set({ detachedShellId, terminalDetached: Boolean(detachedShellId) }),

  recordFocusedShell: (shellId, contextKey) =>
    set((state) => {
      const key = contextKey ?? state.activeContextKey
      return {
        lastShellId: shellId,
        lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [key]: shellId }
      }
    }),

  cleanupMissingProjects: (validProjectIds) =>
    set((state) => {
      const next = cleanupMissingProjectLayouts(
        { activeContextKey: state.activeContextKey, layouts: state.layouts },
        new Set(validProjectIds)
      )
      if (next.activeContextKey === state.activeContextKey && next.layouts === state.layouts) return state
      const derived = navFromLayouts(next.activeContextKey, next.layouts)
      schedulePersistLayouts(next.activeContextKey, next.layouts)
      return {
        activeContextKey: next.activeContextKey,
        layouts: next.layouts,
        projectId: derived.projectId,
        workspace: derived.workspace
      }
    }),

  // --- 兼容状态与动作 ---
  projectId: projectIdFromContextKey(initialPersisted.activeContextKey),
  workspace: null,
  openedWorkspaces: [],
  apifoxUrl: COMPANY_APIFOX_WEB_URL,
  apifoxNav: 0,
  apifoxPageUrl: '',
  apifoxTitle: '',
  apifoxApi: null,
  settingsOpen: false,
  settingsTarget: null,
  search: '',
  logOpen: false,
  logDock: initialLogDock,
  prevLogDock: initialLogDock === 'maximized' ? 'bottom' : initialLogDock,
  terminalDetached: false,
  setTerminalDetached: (terminalDetached) => set({ terminalDetached }),
  mainTerminalTarget: null,
  setMainTerminalTarget: (mainTerminalTarget) => set({ mainTerminalTarget }),
  logTab: null,
  lastShellId: null,
  taskKey: null,
  taskTab: 'tapd',
  localTaskTarget: null,
  todoTarget: null,
  issueId: null,
  returnWorkspace: null,
  dismissedIssueId: null,
  multicaUrl: null,
  multicaNav: 0,

  openWorkspace: (id) =>
    set((state) => {
      if (id === 'multica' || id === 'apifox') {
        const key = state.activeContextKey
        const updated = openTabInLayout(
          ensureContext(state.layouts, key),
          id === 'multica' ? { kind: 'multica', title: 'Multica' } : { kind: 'apifox', title: 'Apifox 接口' }
        )
        const nextLayouts = { ...state.layouts, [key]: updated }
        schedulePersistLayouts(key, nextLayouts)
        return {
          layouts: nextLayouts,
          workspace: id,
          openedWorkspaces: state.openedWorkspaces.includes(id) ? state.openedWorkspaces : [...state.openedWorkspaces, id],
          returnWorkspace: multicaEntryBack(state.workspace, state.returnWorkspace, id),
          settingsOpen: false,
          settingsTarget: null
        }
      }
      const key: WorkbenchContextKey = 'home'
      const updated = openTabInLayout(ensureContext(state.layouts, key), {
        kind: 'page',
        page: id,
        title: PAGE_TITLES[id]
      })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        projectId: null,
        workspace: id,
        openedWorkspaces: state.openedWorkspaces.includes(id) ? state.openedWorkspaces : [...state.openedWorkspaces, id],
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  toggleWorkspace: (id) =>
    set((state) => {
      if (id === 'multica' || id === 'apifox') {
        const key = state.activeContextKey
        const updated = openTabInLayout(
          ensureContext(state.layouts, key),
          id === 'multica' ? { kind: 'multica', title: 'Multica' } : { kind: 'apifox', title: 'Apifox 接口' }
        )
        const nextLayouts = { ...state.layouts, [key]: updated }
        schedulePersistLayouts(key, nextLayouts)
        return { layouts: nextLayouts, workspace: id, settingsOpen: false }
      }
      const key: WorkbenchContextKey = 'home'
      const updated = openTabInLayout(ensureContext(state.layouts, key), {
        kind: 'page',
        page: id,
        title: PAGE_TITLES[id]
      })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { activeContextKey: key, layouts: nextLayouts, projectId: null, workspace: id, settingsOpen: false }
    }),

  closeWorkspace: () =>
    set((state) => {
      const key = state.activeContextKey
      const layout = ensureContext(state.layouts, key)
      const activeId = layout.panes[layout.focusedPaneId].activeTabId
      if (!activeId) return { workspace: null }
      const updated = closeTabInLayout(layout, key, activeId)
      const nextLayouts = { ...state.layouts, [key]: updated }
      const derived = navFromLayouts(key, nextLayouts)
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts, workspace: derived.workspace }
    }),

  focusProject: (id, worktreePath) =>
    set((state) => {
      const targetWt = worktreePath ?? state.activeWorktreeByProject[id]
      let key: WorkbenchContextKey | null = targetWt ? workspaceContextKey(id, targetWt) : null
      if (!key) {
        // 复用已有同项目上下文，否则以 projectId 作为占位键
        const existingKey = (Object.keys(state.layouts) as WorkbenchContextKey[]).find(
          (k) => projectIdFromContextKey(k) === id
        )
        key = existingKey ?? workspaceContextKey(id, id)
      }
      const nextLayouts = state.layouts[key]
        ? state.layouts
        : { ...state.layouts, [key]: emptyContextLayout(key) }
      const derived = navFromLayouts(key, nextLayouts)
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        activeWorktreeByProject: targetWt ? { ...state.activeWorktreeByProject, [id]: targetWt } : state.activeWorktreeByProject,
        projectId: id,
        workspace: derived.workspace,
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  clickProject: (id, worktreePath) =>
    set((state) => {
      const targetWt = worktreePath ?? state.activeWorktreeByProject[id]
      const key = targetWt ? workspaceContextKey(id, targetWt) : workspaceContextKey(id, id)
      const nextLayouts = state.layouts[key]
        ? state.layouts
        : { ...state.layouts, [key]: emptyContextLayout(key) }
      const derived = navFromLayouts(key, nextLayouts)
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        activeWorktreeByProject: targetWt ? { ...state.activeWorktreeByProject, [id]: targetWt } : state.activeWorktreeByProject,
        projectId: id,
        workspace: derived.workspace,
        settingsOpen: false,
        settingsTarget: null
      }
    }),

  showOverview: () =>
    set((state) => {
      const key: WorkbenchContextKey = 'home'
      const updated = openTabInLayout(ensureContext(state.layouts, key), {
        kind: 'page',
        page: 'home',
        title: PAGE_TITLES.home
      })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { activeContextKey: key, layouts: nextLayouts, projectId: null, workspace: null, settingsOpen: false, settingsTarget: null }
    }),

  clearProject: () =>
    set((state) => {
      const key: WorkbenchContextKey = 'home'
      const nextLayouts = state.layouts.home ? state.layouts : { ...state.layouts, home: emptyContextLayout('home') }
      schedulePersistLayouts(key, nextLayouts)
      return { activeContextKey: key, layouts: nextLayouts, projectId: null, workspace: null }
    }),

  openSettings: (target) =>
    set((state) => ({
      ...openSettings({ projectId: state.projectId, workspace: state.workspace, openedWorkspaces: state.openedWorkspaces, settingsOpen: state.settingsOpen }),
      ...(target ? { settingsTarget: { ...target, nonce: (state.settingsTarget?.nonce ?? 0) + 1 } } : {})
    })),
  clearSettingsTarget: () => set({ settingsTarget: null }),
  closeSettings: () => set((state) => ({ ...closeSettings({ projectId: state.projectId, workspace: state.workspace, openedWorkspaces: state.openedWorkspaces, settingsOpen: state.settingsOpen }), settingsTarget: null })),
  toggleSettings: () =>
    set((state) => {
      const next = toggleSettings({ projectId: state.projectId, workspace: state.workspace, openedWorkspaces: state.openedWorkspaces, settingsOpen: state.settingsOpen })
      return next.settingsOpen ? next : { ...next, settingsTarget: null }
    }),
  escapeWorkspace: () =>
    set((state) => {
      if (state.settingsOpen) return { settingsOpen: false, settingsTarget: null }
      if (state.workspace === 'multica') {
        const nav = closeMulticaWorkspace({ projectId: state.projectId, workspace: state.workspace, openedWorkspaces: state.openedWorkspaces, settingsOpen: state.settingsOpen }, state.returnWorkspace)
        return { workspace: nav.workspace, returnWorkspace: null }
      }
      return state
    }),
  setSearch: (search) => set({ search }),
  setLogOpen: (logOpen) => set({ logOpen }),
  setLogDock: (logDock) => set({ logDock }),
  setLogTab: (logTab) =>
    set((state) => {
      if (!logTab) return { logTab: null }
      if (logTab.kind === 'shell') {
        const hit = findTabContext(state.layouts, (t) => t.kind === 'terminal' && t.shellId === logTab.id)
        if (hit) {
          const updated = activateTabInLayout(ensureContext(state.layouts, hit.contextKey), hit.paneId, hit.tab.id)
          const nextLayouts = { ...state.layouts, [hit.contextKey]: updated }
          schedulePersistLayouts(hit.contextKey, nextLayouts)
          return {
            activeContextKey: hit.contextKey,
            layouts: nextLayouts,
            projectId: projectIdFromContextKey(hit.contextKey),
            logTab,
            lastShellId: logTab.id,
            lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [hit.contextKey]: logTab.id },
            settingsOpen: false
          }
        }
        const key = state.activeContextKey
        const updated = openTabInLayout(ensureContext(state.layouts, key), {
          kind: 'terminal',
          title: '终端',
          shellId: logTab.id,
          projectId: state.projectId
        })
        const nextLayouts = { ...state.layouts, [key]: updated }
        return {
          layouts: nextLayouts,
          logTab,
          lastShellId: logTab.id,
          lastFocusedShellByContext: { ...state.lastFocusedShellByContext, [key]: logTab.id },
          settingsOpen: false
        }
      }
      // run tab
      const hit = findTabContext(state.layouts, (t) => t.kind === 'run' && t.runId === logTab.id)
      const key = hit?.contextKey ?? state.activeContextKey
      const updated = openTabInLayout(ensureContext(state.layouts, key), {
        kind: 'run',
        title: '脚本日志',
        runId: logTab.id,
        projectId: state.projectId ?? ''
      })
      const nextLayouts = { ...state.layouts, [key]: updated }
      return { activeContextKey: key, layouts: nextLayouts, logTab, settingsOpen: false }
    }),
  setTaskKey: (taskKey) => set(taskKey ? { taskKey, taskTab: 'tapd' } : { taskKey }),
  setTaskTab: (taskTab) => set({ taskTab }),
  openLocalTask: (id) =>
    set((state) => {
      const key: WorkbenchContextKey = 'home'
      const updated = openTabInLayout(ensureContext(state.layouts, key), { kind: 'page', page: 'tasks', title: PAGE_TITLES.tasks })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { activeContextKey: key, layouts: nextLayouts, projectId: null, workspace: 'tasks', taskTab: 'local', localTaskTarget: { id }, settingsOpen: false }
    }),
  focusTodo: (id) => set({ stickyOpen: true, todoTarget: { id } }),
  setIssueId: (issueId) =>
    set((state) => ({
      issueId,
      dismissedIssueId: issueId && issueId === state.dismissedIssueId ? state.dismissedIssueId : null
    })),
  dismissIssuePanel: () => set((state) => ({ dismissedIssueId: state.issueId })),
  showIssuePanel: () => set({ dismissedIssueId: null }),
  closeMultica: () =>
    set((state) => {
      const key = state.activeContextKey
      const updated = closeTabInLayout(ensureContext(state.layouts, key), key, 'web:multica')
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts, workspace: navFromLayouts(key, nextLayouts).workspace }
    }),
  openIssue: (identifier, url) =>
    set((state) => {
      const key = state.activeContextKey
      const updated = openTabInLayout(ensureContext(state.layouts, key), { kind: 'multica', title: 'Multica', url })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        layouts: nextLayouts,
        workspace: 'multica',
        issueId: identifier,
        dismissedIssueId: null,
        ...(url ? { multicaUrl: url } : {}),
        multicaNav: state.multicaNav + 1,
        settingsOpen: false
      }
    }),
  openMultica: (url) =>
    set((state) => {
      const issueId = url ? multicaIssueKeyFromUrl(url) : state.issueId
      const key = state.activeContextKey
      const updated = openTabInLayout(ensureContext(state.layouts, key), { kind: 'multica', title: 'Multica', url })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        layouts: nextLayouts,
        workspace: 'multica',
        ...(url ? { multicaUrl: url, issueId, multicaNav: state.multicaNav + 1 } : {}),
        dismissedIssueId: issueId && issueId === state.dismissedIssueId ? state.dismissedIssueId : null,
        settingsOpen: false
      }
    }),
  openApifox: (url) =>
    set((state) => {
      const key = state.activeContextKey
      const updated = openTabInLayout(ensureContext(state.layouts, key), { kind: 'apifox', title: 'Apifox 接口', url })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        layouts: nextLayouts,
        workspace: 'apifox',
        ...(url ? { apifoxUrl: url, apifoxNav: state.apifoxNav + 1 } : {}),
        settingsOpen: false
      }
    }),
  closeApifox: () =>
    set((state) => {
      const key = state.activeContextKey
      const updated = closeTabInLayout(ensureContext(state.layouts, key), key, 'web:apifox')
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return { layouts: nextLayouts, workspace: navFromLayouts(key, nextLayouts).workspace }
    }),
  setApifoxPage: (apifoxPageUrl, apifoxTitle) => set({ apifoxPageUrl, apifoxTitle }),
  setApifoxApi: (apifoxApi) => set({ apifoxApi }),
  deposit: null,
  offerDeposit: (deposit) => set({ deposit }),
  clearDeposit: () => set({ deposit: null }),
  projectEditor: null,
  openProjectEditor: (projectEditor) => set({ projectEditor }),
  closeProjectEditor: () => set({ projectEditor: null }),
  dispatchDraft: null,
  setDispatchDraft: (dispatchDraft) => set({ dispatchDraft }),
  clearDispatchDraft: () => set({ dispatchDraft: null }),
  reportDraft: null,
  setReportDraft: (reportDraft) => set({ reportDraft }),
  clearReportDraft: () => set({ reportDraft: null }),
  collapsedCards: loadCollapsedCards(),
  toggleCard: (key, defaultOpen = true) =>
    set((state) => {
      const currentCollapsed = state.collapsedCards[key] ?? !defaultOpen
      const next = { ...state.collapsedCards, [key]: !currentCollapsed }
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return { collapsedCards: next }
    }),
  assistantOpen: false,
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
  toggleAssistant: () => set((state) => ({ assistantOpen: !state.assistantOpen })),
  stickyOpen: false,
  setStickyOpen: (stickyOpen) => set({ stickyOpen }),
  toggleSticky: () => set((state) => ({ stickyOpen: !state.stickyOpen })),
  sidebarCollapsed: loadSidebarCollapsed(),
  toggleSidebar: () =>
    set((state) => {
      const sidebarCollapsed = !state.sidebarCollapsed
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarCollapsed ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return { sidebarCollapsed }
    }),
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  vaultSearchOpen: false,
  setVaultSearchOpen: (vaultSearchOpen) => set({ vaultSearchOpen }),
  workspaceFullscreen: false,
  toggleWorkspaceFullscreen: () => set((state) => ({ workspaceFullscreen: !state.workspaceFullscreen })),
  contextTab: initialContextTab,
  lastContextTab: initialContextTab ?? 'overview',
  setContextTab: (contextTab) => {
    saveContextTab(contextTab)
    set((state) => ({ contextTab, lastContextTab: contextTab ?? state.lastContextTab }))
  },
  toggleContextTab: (tab) =>
    set((state) => {
      const next = state.contextTab === tab ? null : tab
      saveContextTab(next)
      return { contextTab: next, lastContextTab: next ?? tab }
    }),
  toggleContextDrawer: () =>
    set((state) => {
      const next = state.contextTab ? null : state.lastContextTab
      saveContextTab(next)
      return { contextTab: next }
    }),
  inspectorTabs: [],
  activeInspectorKey: null,
  openInspector: (kind, projectId, path, commitHash) =>
    set((state) => {
      const key = state.activeContextKey === 'home'
        ? workspaceContextKey(projectId, state.activeWorktreeByProject[projectId] ?? projectId)
        : state.activeContextKey
      const title = commitHash ? `${basename(path)} (${commitHash.slice(0, 7)})` : basename(path)
      const updated = openTabInLayout(ensureContext(state.layouts, key), {
        kind,
        title,
        projectId,
        path,
        ...(kind === 'diff' && commitHash ? { commitHash } : {})
      })
      const nextLayouts = { ...state.layouts, [key]: updated }
      schedulePersistLayouts(key, nextLayouts)
      return {
        activeContextKey: key,
        layouts: nextLayouts,
        projectId: projectIdFromContextKey(key) ?? projectId,
        settingsOpen: false
      }
    }),
  closeInspectorTab: (key) =>
    set((state) => {
      const ctx = state.activeContextKey
      const updated = closeTabInLayout(ensureContext(state.layouts, ctx), ctx, key)
      const nextLayouts = { ...state.layouts, [ctx]: updated }
      schedulePersistLayouts(ctx, nextLayouts)
      return { layouts: nextLayouts }
    }),
  setActiveInspector: () => undefined,
  theme: loadTheme(),
  setTheme: (theme) => {
    applyTheme(theme)
    set({ theme })
  },
  cycleTheme: () =>
    set((state) => {
      const theme = nextTheme(state.theme)
      applyTheme(theme)
      return { theme }
    })
}))