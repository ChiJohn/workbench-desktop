import { create } from 'zustand'
import type { ReportKind } from '../../../shared/types'
import { COMPANY_APIFOX_WEB_URL, type ApifoxApiRef } from '../../../shared/apifoxWeb'
import { multicaIssueKeyFromUrl } from '../../../shared/multicaWeb'
import {
  clearProject,
  clickProject,
  closeMulticaWorkspace,
  closeSettings,
  closeWorkspace,
  escapeWorkspace,
  focusProject,
  multicaEntryBack,
  openSettings,
  openWorkspace,
  showOverview,
  toggleSettings,
  toggleWorkspace,
  type WorkspaceId,
  type WorkspaceNav
} from '../../../shared/workspaceNav'

export type LogDock = 'bottom' | 'right' | 'left' | 'maximized'

interface UiState {
  projectId: string | null
  workspace: WorkspaceId | null
  openedWorkspaces: WorkspaceId[]
  settingsOpen: boolean
  search: string
  logOpen: boolean
  /** 终端/日志面板停靠位置（类似 Chrome DevTools） */
  logDock: LogDock
  /** 最大化前的停靠位置，用于一键还原 */
  prevLogDock: 'bottom' | 'right' | 'left'
  /** 日志面板当前选中的标签 */
  logTab: { kind: 'run' | 'shell'; id: string } | null
  /** 任务页选中的单子 key */
  taskKey: string | null
  /** 内嵌 Multica 当前打开的任务编号，例如 JINB-1 */
  issueId: string | null
  /** 打开 Multica 之前的工作区。关闭或 Esc 时回到那里；null 表示当时没有别的工作区 */
  returnWorkspace: WorkspaceId | null
  /** 用户收起了这条任务的审查栏，同一条任务不再自动展开 */
  dismissedIssueId: string | null
  /** 内嵌 Multica 当前要打开的地址。空则用设置里的网页地址 */
  multicaUrl: string | null
  /** 同一地址再次跳转时也重新加载 */
  multicaNav: number
  /** 内嵌的公司 Apifox */
  apifoxUrl: string
  apifoxNav: number
  /** 内嵌页当前地址和标题，用来判断是不是某个接口 */
  apifoxPageUrl: string
  apifoxTitle: string
  /** 页面刚拉到的那条接口。地址栏没有接口号时靠它 */
  apifoxApi: ApifoxApiRef | null
  openWorkspace(id: WorkspaceId): void
  toggleWorkspace(id: WorkspaceId): void
  closeWorkspace(): void
  focusProject(id: string): void
  clickProject(id: string): void
  showOverview(): void
  clearProject(): void
  openSettings(): void
  closeSettings(): void
  toggleSettings(): void
  escapeWorkspace(): void
  setSearch(search: string): void
  setLogOpen(open: boolean): void
  setLogDock(dock: LogDock): void
  setLogTab(tab: { kind: 'run' | 'shell'; id: string } | null): void
  setTaskKey(key: string | null): void
  setIssueId(id: string | null): void
  dismissIssuePanel(): void
  showIssuePanel(): void
  /** 收起独立的 Multica 面板，露出原来的页面 */
  closeMultica(): void
  /** 打开内嵌 Multica 的这条任务，并带上审查侧栏 */
  openIssue(identifier: string, url?: string): void
  /** 打开内嵌 Multica。传入地址时打开该页，否则保留当前页 */
  openMultica(url?: string): void
  openApifox(url?: string): void
  closeApifox(): void
  setApifoxPage(url: string, title: string): void
  setApifoxApi(api: ApifoxApiRef | null): void
  /** 任务完成后待沉淀的任务卡 */
  deposit: { task: string; title: string; project: string } | null
  offerDeposit(deposit: { task: string; title: string; project: string }): void
  clearDeposit(): void
  /** 新增或编辑项目；新增时可以带上助手填好的名称和路径 */
  projectEditor: { mode: 'add'; name?: string; repoPath?: string } | { mode: 'edit'; id: string } | null
  openProjectEditor(editor: { mode: 'add'; name?: string; repoPath?: string } | { mode: 'edit'; id: string }): void
  closeProjectEditor(): void
  /** 助手要求打开的派单窗口 */
  dispatchDraft: { tapdKey: string; title?: string } | null
  setDispatchDraft(draft: { tapdKey: string; title?: string }): void
  clearDispatchDraft(): void
  /** 助手要求打开的汇报页 */
  reportDraft: { kind: ReportKind; notes?: string } | null
  setReportDraft(draft: { kind: ReportKind; notes?: string }): void
  clearReportDraft(): void
  /** 模块折叠状态：key → 是否收起 */
  collapsedCards: Record<string, boolean>
  toggleCard(key: string, defaultOpen?: boolean): void
  /** 命令面板，默认 Ctrl+P */
  commandOpen: boolean
  setCommandOpen(open: boolean): void
  /** 快捷键或命令面板打开的 vault 搜索 */
  vaultSearchOpen: boolean
  setVaultSearchOpen(open: boolean): void
}

const COLLAPSED_STORAGE_KEY = 'wb.collapsedCards'
const LOG_DOCK_STORAGE_KEY = 'wb.logDock'

function loadLogDock(): LogDock {
  try {
    const raw = localStorage.getItem(LOG_DOCK_STORAGE_KEY)
    return raw === 'right' || raw === 'left' || raw === 'maximized' ? raw : 'bottom'
  } catch {
    return 'bottom'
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

function navOf(state: WorkspaceNav): WorkspaceNav {
  return {
    projectId: state.projectId,
    workspace: state.workspace,
    openedWorkspaces: state.openedWorkspaces,
    settingsOpen: state.settingsOpen
  }
}

function landed(state: { workspace: WorkspaceId | null; returnWorkspace: WorkspaceId | null }, next: WorkspaceNav) {
  return { ...next, returnWorkspace: multicaEntryBack(state.workspace, state.returnWorkspace, next.workspace) }
}

export const useUi = create<UiState>((set) => ({
  projectId: null,
  workspace: null,
  openedWorkspaces: [],
  apifoxUrl: COMPANY_APIFOX_WEB_URL,
  apifoxNav: 0,
  apifoxPageUrl: '',
  apifoxTitle: '',
  apifoxApi: null,
  settingsOpen: false,
  search: '',
  logOpen: true,
  logDock: loadLogDock(),
  prevLogDock: 'bottom',
  logTab: null,
  taskKey: null,
  issueId: null,
  returnWorkspace: null,
  dismissedIssueId: null,
  multicaUrl: null,
  multicaNav: 0,
  openWorkspace: (id) => set((state) => landed(state, openWorkspace(navOf(state), id))),
  toggleWorkspace: (id) =>
    set((state) => {
      if (!state.settingsOpen && state.workspace === 'multica' && id === 'multica') {
        return landed(state, closeMulticaWorkspace(navOf(state), state.returnWorkspace))
      }
      return landed(state, toggleWorkspace(navOf(state), id))
    }),
  closeWorkspace: () =>
    set((state) => landed(state, state.workspace === 'multica' ? closeMulticaWorkspace(navOf(state), state.returnWorkspace) : closeWorkspace(navOf(state)))),
  focusProject: (id) => set((state) => focusProject(navOf(state), id)),
  clickProject: (id) => set((state) => clickProject(navOf(state), id)),
  showOverview: () => set((state) => landed(state, showOverview(navOf(state)))),
  clearProject: () => set((state) => clearProject(navOf(state))),
  openSettings: () => set((state) => openSettings(navOf(state))),
  closeSettings: () => set((state) => closeSettings(navOf(state))),
  toggleSettings: () => set((state) => toggleSettings(navOf(state))),
  escapeWorkspace: () => set((state) => landed(state, escapeWorkspace(navOf(state), state.returnWorkspace))),
  setSearch: (search) => set({ search }),
  setLogOpen: (logOpen) =>
    set((state) => ({
      logOpen,
      // 最大化状态下点收起时自动还原回普通停靠位置
      logDock: !logOpen && state.logDock === 'maximized' ? state.prevLogDock : state.logDock
    })),
  setLogDock: (nextDock) =>
    set((state) => {
      // 再次点击「最大化」时自动还原回最大化前的停靠位置
      const resolved: LogDock =
        nextDock === 'maximized' && state.logDock === 'maximized' ? state.prevLogDock : nextDock
      const prevLogDock =
        resolved !== 'maximized' ? resolved : state.logDock !== 'maximized' ? state.logDock : state.prevLogDock
      try {
        localStorage.setItem(LOG_DOCK_STORAGE_KEY, resolved)
      } catch {
        // ignore
      }
      return { logDock: resolved, prevLogDock, logOpen: true }
    }),
  setLogTab: (logTab) => set({ logTab }),
  setTaskKey: (taskKey) => set({ taskKey }),
  setIssueId: (issueId) =>
    set((state) => ({
      issueId,
      dismissedIssueId: issueId && issueId === state.dismissedIssueId ? state.dismissedIssueId : null
    })),
  dismissIssuePanel: () => set((state) => ({ dismissedIssueId: state.issueId })),
  showIssuePanel: () => set({ dismissedIssueId: null }),
  closeMultica: () => set((state) => landed(state, closeMulticaWorkspace(navOf(state), state.returnWorkspace))),
  openIssue: (identifier, url) =>
    set((state) => ({
      ...landed(state, openWorkspace(navOf(state), 'multica')),
      issueId: identifier,
      dismissedIssueId: null,
      ...(url ? { multicaUrl: url } : {}),
      multicaNav: state.multicaNav + 1
    })),
  openMultica: (url) =>
    set((state) => {
      const issueId = url ? multicaIssueKeyFromUrl(url) : state.issueId
      return {
        ...landed(state, openWorkspace(navOf(state), 'multica')),
        ...(url ? { multicaUrl: url, issueId, multicaNav: state.multicaNav + 1 } : {}),
        dismissedIssueId: issueId && issueId === state.dismissedIssueId ? state.dismissedIssueId : null
      }
    }),
  openApifox: (url) =>
    set((state) => ({
      ...landed(state, openWorkspace(navOf(state), 'apifox')),
      ...(url ? { apifoxUrl: url, apifoxNav: state.apifoxNav + 1 } : {})
    })),
  closeApifox: () => set((state) => closeWorkspace(navOf(state))),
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
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  vaultSearchOpen: false,
  setVaultSearchOpen: (vaultSearchOpen) => set({ vaultSearchOpen })
}))
