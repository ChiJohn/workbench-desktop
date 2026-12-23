export const WORKSPACE_IDS = ['tasks', 'multica', 'apifox', 'reports', 'knowledge', 'bookmarks'] as const

export type WorkspaceId = (typeof WORKSPACE_IDS)[number]

export const WORKSPACE_LABELS: Record<WorkspaceId, string> = {
  tasks: '任务',
  multica: 'Multica',
  apifox: '接口',
  reports: '汇报',
  knowledge: '知识',
  bookmarks: '收藏'
}

export interface WorkspaceNav {
  projectId: string | null
  workspace: WorkspaceId | null
  openedWorkspaces: WorkspaceId[]
  settingsOpen: boolean
}

export const SPLIT_MIN_MAIN = 980
export const COMPACT_PANE = 760
export const DEFAULT_WORKSPACE_SPLIT = 0.4
export const WORKSPACE_SPLIT_KEY = 'wb.workspaceSplit'
const SPLIT_MIN = 0.32
const SPLIT_MAX = 0.5

export function openWorkspace(state: WorkspaceNav, id: WorkspaceId): WorkspaceNav {
  const openedWorkspaces = state.openedWorkspaces.includes(id) ? state.openedWorkspaces : [...state.openedWorkspaces, id]
  return { ...state, workspace: id, openedWorkspaces, settingsOpen: false }
}

export function closeWorkspace(state: WorkspaceNav): WorkspaceNav {
  return { ...state, workspace: null }
}

/** 关掉 Multica 时回到打开它之前的工作区；当时没有别的工作区就收起面板。 */
export function closeMulticaWorkspace(state: WorkspaceNav, back: WorkspaceId | null): WorkspaceNav {
  if (state.workspace === 'multica' && back && state.openedWorkspaces.includes(back)) {
    return { ...state, workspace: back }
  }
  return closeWorkspace(state)
}

/** 进入 Multica 时记下当前工作区。已经在 Multica 上则保持原来的来源，离开则清掉。 */
export function multicaEntryBack(current: WorkspaceId | null, back: WorkspaceId | null, next: WorkspaceId | null): WorkspaceId | null {
  if (next !== 'multica') return null
  if (current === 'multica') return back
  return current
}

/** Toolbar click. A visible page toggles shut (kept alive). A page hidden under settings is revealed. */
export function toggleWorkspace(state: WorkspaceNav, id: WorkspaceId): WorkspaceNav {
  if (state.settingsOpen) return openWorkspace(state, id)
  if (state.workspace === id) return closeWorkspace(state)
  return openWorkspace(state, id)
}

export function focusProject(state: WorkspaceNav, id: string): WorkspaceNav {
  return { ...state, projectId: id, workspace: null, settingsOpen: false }
}

export function clickProject(state: WorkspaceNav, id: string): WorkspaceNav {
  if (id !== state.projectId || state.workspace !== null || state.settingsOpen) {
    return focusProject(state, id)
  }
  return state
}

export function showOverview(state: WorkspaceNav): WorkspaceNav {
  return { ...state, projectId: null, workspace: null, settingsOpen: false }
}

export function clearProject(state: WorkspaceNav): WorkspaceNav {
  return { ...state, projectId: null }
}

export function openSettings(state: WorkspaceNav): WorkspaceNav {
  return { ...state, settingsOpen: true }
}

export function closeSettings(state: WorkspaceNav): WorkspaceNav {
  return { ...state, settingsOpen: false }
}

export function toggleSettings(state: WorkspaceNav): WorkspaceNav {
  return state.settingsOpen ? closeSettings(state) : openSettings(state)
}

export function escapeWorkspace(state: WorkspaceNav, back: WorkspaceId | null = null): WorkspaceNav {
  if (state.settingsOpen || !state.workspace) return state
  if (state.workspace === 'multica') return closeMulticaWorkspace(state, back)
  return closeWorkspace(state)
}

export function assistantView(state: WorkspaceNav): string {
  if (state.settingsOpen) return 'settings'
  if (state.workspace) return state.workspace
  if (state.projectId) return 'project'
  return 'overview'
}

export function toolbarActive(state: WorkspaceNav, id: 'overview' | 'settings' | WorkspaceId): boolean {
  if (id === 'settings') return state.settingsOpen
  if (state.settingsOpen) return false
  if (id === 'overview') return state.projectId === null && state.workspace === null
  return state.workspace === id
}

export function isWorkspaceOpened(state: Pick<WorkspaceNav, 'openedWorkspaces'>, id: WorkspaceId): boolean {
  return state.openedWorkspaces.includes(id)
}

export function workspaceOverlay(mainWidth: number): boolean {
  return mainWidth < SPLIT_MIN_MAIN
}

export function workspaceCompact(paneWidth: number, overlay: boolean): boolean {
  return overlay || paneWidth < COMPACT_PANE
}

export function clampWorkspaceSplit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WORKSPACE_SPLIT
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value))
}

export function loadWorkspaceSplit(raw: string | null): number {
  if (raw === null) return DEFAULT_WORKSPACE_SPLIT
  return clampWorkspaceSplit(Number(raw))
}
