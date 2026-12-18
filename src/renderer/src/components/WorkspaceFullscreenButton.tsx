import { useUi } from '../stores/ui'

export function WorkspaceFullscreenButton() {
  const on = useUi((s) => s.workspaceFullscreen)
  const toggle = useUi((s) => s.toggleWorkspaceFullscreen)
  return (
    <button type="button" className={`btn btn-small${on ? '' : ' btn-ghost'}`} aria-pressed={on} onClick={toggle}>
      {on ? '退出全屏' : '全屏'}
    </button>
  )
}
