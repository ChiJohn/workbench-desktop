import { DEFAULT_ASSISTANT_HOTKEY, DEFAULT_COMMAND_HOTKEY, acceleratorLabel } from '../../../shared/accelerator'
import type { Project } from '../../../shared/types'
import { projectIdFromContextKey, worktreePathKeyFromContextKey } from '../../../shared/workbenchLayout'
import { usePrefs } from '../queries'
import { useUi } from '../stores/ui'
import { UI_THEMES, type UiTheme } from '../theme'
import {
  IconMoon,
  IconPanelLeft,
  IconPanelRight,
  IconSearch,
  IconSparkles,
  IconSticky,
  IconSun
} from './Icons'

interface Props {
  projects: Project[]
}

function ThemeIcon({ theme }: { theme: UiTheme }) {
  return theme === 'warm' ? <IconSun size={13} /> : <IconMoon size={13} />
}

export function Toolbar({ projects }: Props) {
  const showOverview = useUi((s) => s.showOverview)
  const assistantOpen = useUi((s) => s.assistantOpen)
  const stickyOpen = useUi((s) => s.stickyOpen)
  const sidebarCollapsed = useUi((s) => s.sidebarCollapsed)
  const toggleSidebar = useUi((s) => s.toggleSidebar)
  const activeContextKey = useUi((s) => s.activeContextKey)
  const contextTab = useUi((s) => s.contextTab)
  const toggleContextDrawer = useUi((s) => s.toggleContextDrawer)
  const theme = useUi((s) => s.theme)
  const setTheme = useUi((s) => s.setTheme)
  const prefs = usePrefs()
  const commandChord = prefs.data?.commandHotkey
  const commandHotkey = commandChord === '' ? '' : acceleratorLabel(commandChord || DEFAULT_COMMAND_HOTKEY)
  const assistantChord = prefs.data?.assistantHotkey
  const assistantHotkey = assistantChord === '' ? '' : acceleratorLabel(assistantChord || DEFAULT_ASSISTANT_HOTKEY)

  const projectId = projectIdFromContextKey(activeContextKey)
  const project = projectId ? projects.find((p) => p.id === projectId) : undefined
  const wtKey = worktreePathKeyFromContextKey(activeContextKey)
  const wtLabel = wtKey ? wtKey.split('/').filter(Boolean).at(-1) : null

  return (
    <header className="toolbar toolbar-orca">
      <div className="toolbar-left">
        <button
          type="button"
          className="btn btn-small btn-ghost btn-icon"
          title={sidebarCollapsed ? '展开左栏' : '收起左栏'}
          aria-label={sidebarCollapsed ? '展开左栏' : '收起左栏'}
          onClick={toggleSidebar}
        >
          <IconPanelLeft size={15} />
        </button>
        <button type="button" className="brand" title="回到总览" onClick={showOverview}>
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="12" height="12">
              <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="0.7" />
              <rect x="9" y="2.5" width="4.5" height="4.5" rx="0.7" />
              <rect x="2.5" y="9" width="4.5" height="4.5" rx="0.7" />
              <rect x="9" y="9" width="4.5" height="4.5" rx="0.7" />
            </svg>
          </span>
          Workbench
        </button>
        <span className="toolbar-crumb ellipsis">
          <span className="muted">/</span>
          {project ? (
            <>
              <span className="toolbar-crumb-proj">{project.name}</span>
              {wtLabel && wtLabel !== project.id && (
                <>
                  <span className="muted">/</span>
                  <span className="mono muted ellipsis">{wtLabel}</span>
                </>
              )}
            </>
          ) : (
            <span className="muted">全局</span>
          )}
        </span>
      </div>

      <div className="toolbar-center">
        <button
          type="button"
          className="cmdk-center"
          title={commandHotkey ? `命令面板（${commandHotkey}）` : '命令面板'}
          onClick={() => useUi.getState().setCommandOpen(true)}
        >
          <IconSearch size={13} />
          <span className="cmdk-center-text ellipsis">搜索工作树、Tab、任务或设置…</span>
          {commandHotkey && <span className="cmdk-kbd mono">{commandHotkey}</span>}
        </button>
      </div>

      <div className="toolbar-right">
        <div className="theme-switch" role="group" aria-label="切换浅色与暗色模式">
          {UI_THEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`theme-pill${theme === item.id ? ' on' : ''}`}
              title={item.desc}
              aria-pressed={theme === item.id}
              onClick={() => setTheme(item.id)}
            >
              <ThemeIcon theme={item.id} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <span className="toolbar-sep" aria-hidden="true" />

        <button
          type="button"
          data-tool="assistant"
          title={assistantHotkey ? `助手（${assistantHotkey}）` : '助手'}
          className={`btn btn-small btn-ghost${assistantOpen ? ' active' : ''}`}
          aria-pressed={assistantOpen}
          onClick={() => useUi.getState().toggleAssistant()}
        >
          <IconSparkles size={14} />
          <span>助手</span>
        </button>
        <button
          type="button"
          data-tool="sticky"
          title="便利贴与待办"
          className={`btn btn-small btn-ghost${stickyOpen ? ' active' : ''}`}
          aria-pressed={stickyOpen}
          onClick={() => useUi.getState().toggleSticky()}
        >
          <IconSticky size={14} />
          <span>便利贴</span>
        </button>

        {projectId && (
          <>
            <span className="toolbar-sep" aria-hidden="true" />
            <button
              type="button"
              className={`btn btn-small btn-ghost btn-icon${contextTab ? ' active' : ''}`}
              title={contextTab ? '收起右侧检查器（Ctrl+\\）' : '展开右侧检查器：概览 / 文件 / Git（Ctrl+\\）'}
              aria-label={contextTab ? '收起右侧检查器' : '展开右侧检查器'}
              aria-pressed={Boolean(contextTab)}
              onClick={toggleContextDrawer}
            >
              <IconPanelRight size={15} />
            </button>
          </>
        )}
      </div>
    </header>
  )
}