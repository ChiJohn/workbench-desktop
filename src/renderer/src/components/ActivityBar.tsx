import type { ComponentType } from 'react'
import { isWorkspaceOpened, toolbarActive, WORKSPACE_LABELS, type WorkspaceId } from '../../../shared/workspaceNav'
import { useUi } from '../stores/ui'
import {
  IconApi,
  IconBookmarks,
  IconKnowledge,
  IconMultica,
  IconOverview,
  IconReports,
  IconSettings,
  IconTasks,
  IconTerminal
} from './Icons'
import { focusDetachedTerminal } from './useTerminalWindow'

interface Props {
  taskCount?: number
}

const WORKSPACE_ITEMS: { id: WorkspaceId; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'tasks', Icon: IconTasks },
  { id: 'multica', Icon: IconMultica },
  { id: 'apifox', Icon: IconApi },
  { id: 'reports', Icon: IconReports },
  { id: 'knowledge', Icon: IconKnowledge },
  { id: 'bookmarks', Icon: IconBookmarks }
]

export function ActivityBar({ taskCount }: Props) {
  const projectId = useUi((s) => s.projectId)
  const workspace = useUi((s) => s.workspace)
  const openedWorkspaces = useUi((s) => s.openedWorkspaces)
  const settingsOpen = useUi((s) => s.settingsOpen)
  const logOpen = useUi((s) => s.logOpen)
  const logDock = useUi((s) => s.logDock)
  const terminalDetached = useUi((s) => s.terminalDetached)
  const setLogOpen = useUi((s) => s.setLogOpen)
  const toggleWorkspace = useUi((s) => s.toggleWorkspace)
  const showOverview = useUi((s) => s.showOverview)
  const toggleSettings = useUi((s) => s.toggleSettings)

  const nav = { projectId, workspace, openedWorkspaces, settingsOpen }
  const terminalVisible = logOpen && !(logDock === 'workspace' && settingsOpen && !terminalDetached)
  const terminalInMain = terminalVisible && logDock === 'workspace' && !terminalDetached
  const overviewActive = !terminalInMain && toolbarActive(nav, 'overview')

  const workspaceTip = (id: WorkspaceId) => {
    const label = WORKSPACE_LABELS[id]
    if (!terminalInMain && toolbarActive(nav, id)) return `收起「${label}」面板（后台保持状态）`
    if (isWorkspaceOpened(nav, id)) return `切换到已打开的「${label}」面板`
    return `打开「${label}」面板`
  }

  return (
    <aside className="activity-bar" aria-label="工作区导航">
      <button
        type="button"
        className={`activity-btn${overviewActive ? ' active' : ''}`}
        title="总览"
        aria-label="总览"
        aria-pressed={overviewActive}
        onClick={showOverview}
      >
        <IconOverview size={17} />
      </button>

      {WORKSPACE_ITEMS.map(({ id, Icon }) => {
        const active = !terminalInMain && toolbarActive(nav, id)
        const opened = !active && isWorkspaceOpened(nav, id)
        return (
          <button
            key={id}
            type="button"
            className={`activity-btn${active ? ' active' : ''}${opened ? ' opened' : ''}`}
            title={workspaceTip(id)}
            aria-label={WORKSPACE_LABELS[id]}
            aria-pressed={active}
            onClick={() => toggleWorkspace(id)}
          >
            <Icon size={17} />
            {id === 'tasks' && taskCount !== undefined && taskCount > 0 && (
              <span className="activity-badge">{taskCount > 99 ? '99+' : taskCount}</span>
            )}
          </button>
        )
      })}

      <div className="activity-spacer" />

      <button
        type="button"
        className={`activity-btn${terminalVisible ? ' active-soft' : ''}`}
        title={terminalVisible ? '收起终端与日志（Ctrl+`）' : '展开终端与日志（Ctrl+`）'}
        aria-label="终端与日志"
        aria-pressed={terminalVisible}
        onClick={() => {
          if (!focusDetachedTerminal()) setLogOpen(!terminalVisible)
        }}
      >
        <IconTerminal size={17} />
      </button>

      <button
        type="button"
        className={`activity-btn${toolbarActive(nav, 'settings') ? ' active' : ''}`}
        title="设置"
        aria-label="设置"
        aria-pressed={toolbarActive(nav, 'settings')}
        onClick={toggleSettings}
      >
        <IconSettings size={17} />
      </button>
    </aside>
  )
}
