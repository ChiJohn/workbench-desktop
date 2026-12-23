export type WorkbenchContextKey = 'home' | `ws:${string}`
export type WorkbenchPageId = 'home' | 'tasks' | 'reports' | 'knowledge' | 'bookmarks'
export type PaneId = 'primary' | 'secondary'
export type SplitDirection = 'none' | 'row' | 'col'

export type WorkbenchTab =
  | { id: string; kind: 'terminal'; title: string; shellId: string; projectId: string | null }
  | { id: string; kind: 'run'; title: string; runId: string; projectId: string }
  | { id: string; kind: 'chat'; title: string; chatId: string; projectId: string; provider: 'cursor' | 'acp' | 'claude' | 'codex' }
  | { id: string; kind: 'file'; title: string; projectId: string; path: string }
  | { id: string; kind: 'diff'; title: string; projectId: string; path: string; commitHash?: string }
  | { id: string; kind: 'changes'; title: string; projectId: string }
  | { id: string; kind: 'multica'; title: string; url?: string }
  | { id: string; kind: 'apifox'; title: string; url?: string }
  | { id: string; kind: 'page'; page: WorkbenchPageId; title: string }

export type NewWorkbenchTab =
  | { kind: 'terminal'; title: string; shellId: string; projectId: string | null }
  | { kind: 'run'; title: string; runId: string; projectId: string }
  | { kind: 'chat'; title: string; chatId: string; projectId: string; provider: 'cursor' | 'acp' | 'claude' | 'codex' }
  | { kind: 'file'; title: string; projectId: string; path: string }
  | { kind: 'diff'; title: string; projectId: string; path: string; commitHash?: string }
  | { kind: 'changes'; title: string; projectId: string }
  | { kind: 'multica'; title: string; url?: string }
  | { kind: 'apifox'; title: string; url?: string }
  | { kind: 'page'; page: WorkbenchPageId; title: string }

export interface PaneState {
  id: PaneId
  tabIds: string[]
  activeTabId: string | null
}

export interface ContextLayout {
  tabs: Record<string, WorkbenchTab>
  panes: { primary: PaneState; secondary: PaneState }
  splitDirection: SplitDirection
  splitRatio: number
  focusedPaneId: PaneId
}

export interface PersistedWorkbenchState {
  activeContextKey: WorkbenchContextKey
  layouts: Record<WorkbenchContextKey, ContextLayout>
}

export const WORKBENCH_LAYOUTS_STORAGE_KEY = 'wb.workbenchLayouts.v1'
export const DEFAULT_SPLIT_RATIO = 0.5
const MIN_SPLIT_RATIO = 0.25
const MAX_SPLIT_RATIO = 0.75

export const PAGE_TITLES: Record<WorkbenchPageId, string> = {
  home: '总览',
  tasks: '任务',
  reports: '汇报',
  knowledge: '知识',
  bookmarks: '收藏'
}

export function normalizeWorktreePath(dir: string): string {
  return dir.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function workspaceContextKey(projectId: string, worktreePath: string): WorkbenchContextKey {
  return `ws:${projectId}:${normalizeWorktreePath(worktreePath)}`
}

/**
 * 解析 `ws:<projectId>:<normalizedWorktreePath>`。
 * Windows 的 projectId 形如 `d:\job\code\repo`（包含盘符冒号），
 * 不能直接用 `rest.indexOf(':')` 切分，否则会把 projectId 截断成 `"d"`。
 */
function splitWorkspaceContextKey(key: WorkbenchContextKey): { projectId: string; worktreePath: string | null } | null {
  if (key === 'home' || !key.startsWith('ws:')) return null
  const rest = key.slice(3)
  if (!rest) return null
  // 1) 优先匹配 `:<drive>:/`（Windows 规范化路径边界）
  const winSep = rest.match(/:([a-z]:\/)/i)
  if (winSep && winSep.index !== undefined && winSep.index > 0) {
    return { projectId: rest.slice(0, winSep.index), worktreePath: rest.slice(winSep.index + 1) }
  }
  // 2) 匹配 `:/`（POSIX 规范化路径边界；跳过盘符位置 `d:/`）
  const fallbackStart = /^[a-z]:[\\/]/i.test(rest) ? 2 : 0
  const posixIdx = rest.indexOf(':/', fallbackStart)
  if (posixIdx > 0) {
    return { projectId: rest.slice(0, posixIdx), worktreePath: rest.slice(posixIdx + 1) }
  }
  // 3) 兼容无路径前缀的占位键（如 `ws:p1:p1` 或 `ws:d:\repo:d:\repo`）
  const sep = rest.indexOf(':', fallbackStart)
  if (sep > 0) {
    return { projectId: rest.slice(0, sep), worktreePath: rest.slice(sep + 1) }
  }
  return { projectId: rest, worktreePath: null }
}

export function projectIdFromContextKey(key: WorkbenchContextKey): string | null {
  return splitWorkspaceContextKey(key)?.projectId ?? null
}

export function worktreePathKeyFromContextKey(key: WorkbenchContextKey): string | null {
  return splitWorkspaceContextKey(key)?.worktreePath ?? null
}

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, ratio))
}

export function stableTabId(tab: NewWorkbenchTab): string {
  switch (tab.kind) {
    case 'terminal':
      return `term:${tab.shellId}`
    case 'run':
      return `run:${tab.runId}`
    case 'chat':
      return `chat:${tab.chatId}`
    case 'file':
      return `file:${tab.projectId}:${tab.path.replace(/\\/g, '/')}`
    case 'diff':
      return tab.commitHash
        ? `diff:${tab.projectId}:${tab.commitHash}:${tab.path.replace(/\\/g, '/')}`
        : `diff:${tab.projectId}:${tab.path.replace(/\\/g, '/')}`
    case 'changes':
      return `changes:${tab.projectId}`
    case 'multica':
      return 'web:multica'
    case 'apifox':
      return 'web:apifox'
    case 'page':
      return `page:${tab.page}`
  }
}

export function emptyContextLayout(contextKey: WorkbenchContextKey): ContextLayout {
  if (contextKey === 'home') {
    const id = 'page:home'
    return {
      tabs: { [id]: { id, kind: 'page', page: 'home', title: PAGE_TITLES.home } },
      panes: {
        primary: { id: 'primary', tabIds: [id], activeTabId: id },
        secondary: { id: 'secondary', tabIds: [], activeTabId: null }
      },
      splitDirection: 'none',
      splitRatio: DEFAULT_SPLIT_RATIO,
      focusedPaneId: 'primary'
    }
  }
  return {
    tabs: {},
    panes: {
      primary: { id: 'primary', tabIds: [], activeTabId: null },
      secondary: { id: 'secondary', tabIds: [], activeTabId: null }
    },
    splitDirection: 'none',
    splitRatio: DEFAULT_SPLIT_RATIO,
    focusedPaneId: 'primary'
  }
}

function otherPane(paneId: PaneId): PaneId {
  return paneId === 'primary' ? 'secondary' : 'primary'
}

function paneContainingTab(layout: ContextLayout, tabId: string): PaneId | null {
  if (layout.panes.primary.tabIds.includes(tabId)) return 'primary'
  if (layout.panes.secondary.tabIds.includes(tabId)) return 'secondary'
  return null
}

export function ensureContext(
  layouts: Record<WorkbenchContextKey, ContextLayout>,
  key: WorkbenchContextKey
): ContextLayout {
  return layouts[key] ?? emptyContextLayout(key)
}

export function openTabInLayout(
  layout: ContextLayout,
  spec: NewWorkbenchTab,
  targetPane?: PaneId
): ContextLayout {
  const id = stableTabId(spec)
  const nextTab: WorkbenchTab = { id, ...spec }
  const existingPane = paneContainingTab(layout, id)
  if (existingPane) {
    const pane = layout.panes[existingPane]
    return {
      ...layout,
      tabs: { ...layout.tabs, [id]: nextTab },
      panes: {
        ...layout.panes,
        [existingPane]: { ...pane, activeTabId: id }
      },
      focusedPaneId: existingPane
    }
  }

  const paneId: PaneId =
    targetPane && layout.splitDirection !== 'none'
      ? targetPane
      : layout.splitDirection !== 'none'
        ? layout.focusedPaneId
        : 'primary'
  const pane = layout.panes[paneId]
  return {
    ...layout,
    tabs: { ...layout.tabs, [id]: nextTab },
    panes: {
      ...layout.panes,
      [paneId]: {
        ...pane,
        tabIds: [...pane.tabIds, id],
        activeTabId: id
      }
    },
    focusedPaneId: paneId
  }
}

export function activateTabInLayout(layout: ContextLayout, paneId: PaneId, tabId: string): ContextLayout {
  const pane = layout.panes[paneId]
  if (!pane.tabIds.includes(tabId)) return layout
  return {
    ...layout,
    panes: {
      ...layout.panes,
      [paneId]: { ...pane, activeTabId: tabId }
    },
    focusedPaneId: paneId
  }
}

export function closeTabInLayout(
  layout: ContextLayout,
  contextKey: WorkbenchContextKey,
  tabId: string
): ContextLayout {
  const paneId = paneContainingTab(layout, tabId)
  if (!paneId) return layout

  const pane = layout.panes[paneId]
  const idx = pane.tabIds.indexOf(tabId)
  const nextIds = pane.tabIds.filter((id) => id !== tabId)
  const nextActive =
    pane.activeTabId === tabId
      ? (nextIds[Math.min(idx, nextIds.length - 1)] ?? null)
      : pane.activeTabId

  const nextTabs = { ...layout.tabs }
  delete nextTabs[tabId]

  const nextPanes = {
    ...layout.panes,
    [paneId]: { ...pane, tabIds: nextIds, activeTabId: nextActive }
  }

  if (nextIds.length === 0 && layout.splitDirection !== 'none') {
    const keepId = otherPane(paneId)
    const keepPane = nextPanes[keepId]
    return {
      ...layout,
      tabs: nextTabs,
      panes: {
        primary: { id: 'primary', tabIds: keepPane.tabIds, activeTabId: keepPane.activeTabId },
        secondary: { id: 'secondary', tabIds: [], activeTabId: null }
      },
      splitDirection: 'none',
      focusedPaneId: 'primary'
    }
  }

  if (nextIds.length === 0 && contextKey === 'home') {
    return emptyContextLayout('home')
  }

  return {
    ...layout,
    tabs: nextTabs,
    panes: nextPanes,
    focusedPaneId: layout.splitDirection === 'none' ? 'primary' : layout.focusedPaneId
  }
}

export function setSplitInLayout(layout: ContextLayout, direction: SplitDirection): ContextLayout {
  if (direction === 'none') {
    if (layout.splitDirection === 'none') return layout
    const mergedIds = [...layout.panes.primary.tabIds, ...layout.panes.secondary.tabIds]
    const active =
      layout.focusedPaneId === 'secondary'
        ? (layout.panes.secondary.activeTabId ?? layout.panes.primary.activeTabId)
        : (layout.panes.primary.activeTabId ?? layout.panes.secondary.activeTabId)
    return {
      ...layout,
      panes: {
        primary: { id: 'primary', tabIds: mergedIds, activeTabId: active ?? mergedIds[0] ?? null },
        secondary: { id: 'secondary', tabIds: [], activeTabId: null }
      },
      splitDirection: 'none',
      focusedPaneId: 'primary'
    }
  }

  if (layout.splitDirection !== 'none') {
    return { ...layout, splitDirection: direction }
  }

  const primaryIds = [...layout.panes.primary.tabIds]
  let primaryActive = layout.panes.primary.activeTabId
  let secondaryIds: string[] = []
  let secondaryActive: string | null = null

  if (primaryIds.length > 1) {
    // Move one non-active tab if possible so the user sees two distinct tabs side by side.
    const candidateIdx = primaryIds.findLastIndex((id) => id !== primaryActive)
    const moveIdx = candidateIdx >= 0 ? candidateIdx : primaryIds.length - 1
    const [moved] = primaryIds.splice(moveIdx, 1)
    secondaryIds = [moved]
    secondaryActive = moved
    if (primaryActive === moved) primaryActive = primaryIds[primaryIds.length - 1] ?? null
  }

  return {
    ...layout,
    panes: {
      primary: { id: 'primary', tabIds: primaryIds, activeTabId: primaryActive },
      secondary: { id: 'secondary', tabIds: secondaryIds, activeTabId: secondaryActive }
    },
    splitDirection: direction,
    focusedPaneId: 'primary'
  }
}

export function moveTabToOtherPaneInLayout(layout: ContextLayout, tabId: string): ContextLayout {
  const fromId = paneContainingTab(layout, tabId)
  if (!fromId) return layout
  const toId = otherPane(fromId)

  if (layout.splitDirection === 'none') {
    if (layout.panes.primary.tabIds.length <= 1) return layout
    const nextPrimaryIds = layout.panes.primary.tabIds.filter((id) => id !== tabId)
    const nextPrimaryActive =
      layout.panes.primary.activeTabId === tabId
        ? (nextPrimaryIds[nextPrimaryIds.length - 1] ?? null)
        : layout.panes.primary.activeTabId
    return {
      ...layout,
      panes: {
        primary: { id: 'primary', tabIds: nextPrimaryIds, activeTabId: nextPrimaryActive },
        secondary: { id: 'secondary', tabIds: [tabId], activeTabId: tabId }
      },
      splitDirection: 'row',
      focusedPaneId: 'secondary'
    }
  }

  const fromIds = layout.panes[fromId].tabIds.filter((id) => id !== tabId)
  const fromActive =
    layout.panes[fromId].activeTabId === tabId
      ? (fromIds[fromIds.length - 1] ?? null)
      : layout.panes[fromId].activeTabId
  const toIds = [...layout.panes[toId].tabIds, tabId]

  if (fromIds.length === 0) {
    return {
      ...layout,
      panes: {
        primary: { id: 'primary', tabIds: toIds, activeTabId: tabId },
        secondary: { id: 'secondary', tabIds: [], activeTabId: null }
      },
      splitDirection: 'none',
      focusedPaneId: 'primary'
    }
  }

  return {
    ...layout,
    panes: {
      ...layout.panes,
      [fromId]: { id: fromId, tabIds: fromIds, activeTabId: fromActive },
      [toId]: { id: toId, tabIds: toIds, activeTabId: tabId }
    },
    focusedPaneId: toId
  }
}

export function cycleTabInPane(layout: ContextLayout, paneId: PaneId, step: 1 | -1): ContextLayout {
  const pane = layout.panes[paneId]
  if (pane.tabIds.length <= 1) return layout
  const idx = pane.activeTabId ? pane.tabIds.indexOf(pane.activeTabId) : 0
  const nextIdx = (idx + step + pane.tabIds.length) % pane.tabIds.length
  return activateTabInLayout(layout, paneId, pane.tabIds[nextIdx])
}

export function isPersistableTab(tab: WorkbenchTab): boolean {
  return tab.kind !== 'terminal' && tab.kind !== 'run' && tab.kind !== 'chat'
}

export function serializeLayouts(
  activeContextKey: WorkbenchContextKey,
  layouts: Record<WorkbenchContextKey, ContextLayout>
): PersistedWorkbenchState {
  const out: Record<WorkbenchContextKey, ContextLayout> = {
    home: emptyContextLayout('home')
  }
  for (const [key, layout] of Object.entries(layouts) as [WorkbenchContextKey, ContextLayout][]) {
    const kept: Record<string, WorkbenchTab> = {}
    for (const [id, tab] of Object.entries(layout.tabs)) {
      if (isPersistableTab(tab)) kept[id] = tab
    }
    const primaryIds = layout.panes.primary.tabIds.filter((id) => Boolean(kept[id]))
    const secondaryIds = layout.panes.secondary.tabIds.filter((id) => Boolean(kept[id]))
    if (key !== 'home' && Object.keys(kept).length === 0) continue

    const splitDirection =
      layout.splitDirection !== 'none' && primaryIds.length > 0 && secondaryIds.length > 0
        ? layout.splitDirection
        : 'none'

    if (splitDirection === 'none') {
      const merged = [...primaryIds, ...secondaryIds]
      const active =
        (layout.panes.primary.activeTabId && kept[layout.panes.primary.activeTabId] ? layout.panes.primary.activeTabId : null) ??
        (layout.panes.secondary.activeTabId && kept[layout.panes.secondary.activeTabId] ? layout.panes.secondary.activeTabId : null) ??
        merged[0] ??
        null
      if (key === 'home' && merged.length === 0) {
        out.home = emptyContextLayout('home')
      } else {
        out[key] = {
          tabs: kept,
          panes: {
            primary: { id: 'primary', tabIds: merged, activeTabId: active },
            secondary: { id: 'secondary', tabIds: [], activeTabId: null }
          },
          splitDirection: 'none',
          splitRatio: clampSplitRatio(layout.splitRatio),
          focusedPaneId: 'primary'
        }
      }
    } else {
      out[key] = {
        tabs: kept,
        panes: {
          primary: {
            id: 'primary',
            tabIds: primaryIds,
            activeTabId:
              layout.panes.primary.activeTabId && kept[layout.panes.primary.activeTabId]
                ? layout.panes.primary.activeTabId
                : (primaryIds[0] ?? null)
          },
          secondary: {
            id: 'secondary',
            tabIds: secondaryIds,
            activeTabId:
              layout.panes.secondary.activeTabId && kept[layout.panes.secondary.activeTabId]
                ? layout.panes.secondary.activeTabId
                : (secondaryIds[0] ?? null)
          }
        },
        splitDirection,
        splitRatio: clampSplitRatio(layout.splitRatio),
        focusedPaneId: layout.focusedPaneId
      }
    }
  }
  return { activeContextKey, layouts: out }
}

export function loadPersistedLayouts(raw: string | null): PersistedWorkbenchState {
  const fallback: PersistedWorkbenchState = {
    activeContextKey: 'home',
    layouts: { home: emptyContextLayout('home') }
  }
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedWorkbenchState>
    if (!parsed || typeof parsed !== 'object' || !parsed.layouts || typeof parsed.layouts !== 'object') {
      return fallback
    }
    const sanitized = serializeLayouts(
      typeof parsed.activeContextKey === 'string' && (parsed.activeContextKey === 'home' || parsed.activeContextKey.startsWith('ws:'))
        ? (parsed.activeContextKey as WorkbenchContextKey)
        : 'home',
      parsed.layouts as Record<WorkbenchContextKey, ContextLayout>
    )
    if (!sanitized.layouts.home) sanitized.layouts.home = emptyContextLayout('home')
    return sanitized
  } catch {
    return fallback
  }
}

export function findTabContext(
  layouts: Record<WorkbenchContextKey, ContextLayout>,
  predicate: (tab: WorkbenchTab, contextKey: WorkbenchContextKey) => boolean
): { contextKey: WorkbenchContextKey; paneId: PaneId; tab: WorkbenchTab } | null {
  for (const [contextKey, layout] of Object.entries(layouts) as [WorkbenchContextKey, ContextLayout][]) {
    for (const paneId of ['primary', 'secondary'] as const) {
      for (const tabId of layout.panes[paneId].tabIds) {
        const tab = layout.tabs[tabId]
        if (tab && predicate(tab, contextKey)) {
          return { contextKey, paneId, tab }
        }
      }
    }
  }
  return null
}

export function cleanupMissingProjectLayouts(
  state: PersistedWorkbenchState,
  validProjectIds: Set<string>
): PersistedWorkbenchState {
  let changed = false
  const nextLayouts: Record<WorkbenchContextKey, ContextLayout> = { ...state.layouts }
  for (const key of Object.keys(nextLayouts) as WorkbenchContextKey[]) {
    const pid = projectIdFromContextKey(key)
    if (pid && !validProjectIds.has(pid)) {
      delete nextLayouts[key]
      changed = true
    }
  }
  const activePid = projectIdFromContextKey(state.activeContextKey)
  const nextActive: WorkbenchContextKey = activePid && !validProjectIds.has(activePid) ? 'home' : state.activeContextKey
  if (!changed && nextActive === state.activeContextKey) return state
  if (!nextLayouts.home) nextLayouts.home = emptyContextLayout('home')
  return { activeContextKey: nextActive, layouts: nextLayouts }
}