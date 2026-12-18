import type { ShellKind } from '../../shared/types'

export type TerminalTab = { kind: 'run' | 'shell'; id: string }

export const SHELL_CHOICES: ReadonlyArray<{ kind: ShellKind; label: string }> = [
  { kind: 'powershell', label: 'PowerShell' },
  { kind: 'bash', label: 'Git Bash' },
  { kind: 'cmd', label: 'CMD' }
]

const SHELL_KIND_KEY = 'wb.shellKind'

export function defaultShellKind(): ShellKind {
  try {
    const saved = localStorage.getItem(SHELL_KIND_KEY)
    if (saved === 'bash' || saved === 'cmd') return saved
  } catch { /* use PowerShell */ }
  return 'powershell'
}

export function rememberShellKind(kind: ShellKind): void {
  try { localStorage.setItem(SHELL_KIND_KEY, kind) } catch { /* session choice still works */ }
}

export function terminalShortcut(
  open: boolean,
  active: TerminalTab | null,
  lastShellId: string | null,
  shells: readonly string[]
): { kind: 'hide' | 'create' } | { kind: 'show'; id: string } {
  if (open && active?.kind === 'shell' && shells.includes(active.id)) return { kind: 'hide' }
  const id = active?.kind === 'shell' && shells.includes(active.id) ? active.id
    : lastShellId && shells.includes(lastShellId) ? lastShellId : shells.at(-1)
  return id ? { kind: 'show', id } : { kind: 'create' }
}

export function adjacentTerminalTab(
  tabs: readonly TerminalTab[],
  active: TerminalTab | null,
  direction: -1 | 1
): TerminalTab | null {
  const index = tabs.findIndex((tab) => tab.id === active?.id && tab.kind === active.kind)
  if (!tabs.length) return null
  if (index < 0) return tabs[direction === 1 ? 0 : tabs.length - 1] ?? null
  return tabs[(index + direction + tabs.length) % tabs.length] ?? null
}
