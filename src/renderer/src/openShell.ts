import type { ShellKind } from '../../shared/types'
import { api, unwrap } from './api'
import { useShells } from './stores/shells'
import { toast } from './stores/toast'
import { useUi } from './stores/ui'
import { defaultShellKind } from './terminalPanel'
import { ensureTerminal, focusTerminal } from './terminals'

export async function openInteractiveShell(
  projectId: string | null,
  kind: ShellKind = defaultShellKind(),
  size = { cols: 100, rows: 24 }
): Promise<boolean> {
  try {
    const session = await unwrap(api.shell.open(projectId, size.cols, size.rows, kind))
    ensureTerminal(session.id, true)
    useShells.getState().upsert(session)
    useUi.getState().openTab({
      kind: 'terminal',
      title: session.title || '终端',
      shellId: session.id,
      projectId
    })
    requestAnimationFrame(() => focusTerminal(session.id))
    return true
  } catch (error) {
    toast.error(error, '终端没有打开')
    return false
  }
}