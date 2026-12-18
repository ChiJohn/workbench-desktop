import { useQueryClient } from '@tanstack/react-query'
import { DEFAULT_ASSISTANT_HOTKEY, DEFAULT_COMMAND_HOTKEY, acceleratorLabel } from '../../../shared/accelerator'
import type { Project } from '../../../shared/types'
import { qk, useFetchAll, usePrefs } from '../queries'
import { useUi } from '../stores/ui'
import { UI_THEMES, type UiTheme } from '../theme'
import {
  IconFetch,
  IconMoon,
  IconRefresh,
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
  const qc = useQueryClient()
  const showOverview = useUi((s) => s.showOverview)
  const fetchAll = useFetchAll(projects)
  const assistantOpen = useUi((s) => s.assistantOpen)
  const stickyOpen = useUi((s) => s.stickyOpen)
  const theme = useUi((s) => s.theme)
  const setTheme = useUi((s) => s.setTheme)
  const prefs = usePrefs()
  const commandChord = prefs.data?.commandHotkey
  const commandHotkey = commandChord === '' ? '' : acceleratorLabel(commandChord || DEFAULT_COMMAND_HOTKEY)
  const assistantChord = prefs.data?.assistantHotkey
  const assistantHotkey = assistantChord === '' ? '' : acceleratorLabel(assistantChord || DEFAULT_ASSISTANT_HOTKEY)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.registry })
    qc.invalidateQueries({ queryKey: qk.status })
  }

  return (
    <header className="toolbar">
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

      <div className="toolbar-center">
        <button
          type="button"
          className="cmdk-center"
          title={commandHotkey ? `命令面板（${commandHotkey}）` : '命令面板'}
          onClick={() => useUi.getState().setCommandOpen(true)}
        >
          <IconSearch size={13} />
          <span className="cmdk-center-text ellipsis">搜索项目、任务、命令或知识库…</span>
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
          className="btn btn-small btn-ghost"
          title="对全部项目执行 git fetch"
          disabled={fetchAll.isPending}
          onClick={() => fetchAll.mutate()}
        >
          <IconFetch size={14} />
          <span>{fetchAll.isPending ? 'Fetch…' : 'Fetch'}</span>
        </button>
        <button type="button" className="btn btn-small btn-ghost" title="刷新项目列表与 Git 状态" onClick={refresh}>
          <IconRefresh size={14} />
          <span>刷新</span>
        </button>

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
          title="便利贴"
          className={`btn btn-small btn-ghost${stickyOpen ? ' active' : ''}`}
          aria-pressed={stickyOpen}
          onClick={() => useUi.getState().toggleSticky()}
        >
          <IconSticky size={14} />
          <span>便利贴</span>
        </button>
      </div>
    </header>
  )
}
