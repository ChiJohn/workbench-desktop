import { afterEach, describe, expect, it } from 'vitest'
import { adjacentTerminalTab, readTerminalDock, selectWorktreeTab, terminalShortcut, terminalWorktreeKey } from '../renderer/src/terminalPanel'
import { useUi } from '../renderer/src/stores/ui'

afterEach(() => useUi.setState(useUi.getInitialState(), true))

describe('terminal panel navigation', () => {
  it('defaults to the main area without overriding a saved dock', () => {
    expect(readTerminalDock(null)).toBe('workspace')
    expect(readTerminalDock('workspace')).toBe('workspace')
    expect(readTerminalDock('bottom')).toBe('bottom')
    expect(readTerminalDock('right')).toBe('right')
  })

  it('restores a worktree tab instead of following a selection from another directory', () => {
    const first = { kind: 'shell', id: 'a' } as const
    const newest = { kind: 'shell', id: 'b' } as const
    const other = { kind: 'shell', id: 'other' } as const
    const tabs = [first, newest]
    expect(selectWorktreeTab(tabs, other, 'a', 'b')).toEqual(first)
    expect(selectWorktreeTab(tabs, newest, 'a', 'a')).toEqual(newest)
    expect(selectWorktreeTab(tabs, other, 'closed', 'a')).toEqual(first)
    expect(selectWorktreeTab([], other, 'a')).toBeNull()
    expect(terminalWorktreeKey('D:\\Repo\\Task\\')).toBe(terminalWorktreeKey('d:/repo/task'))
  })

  it('isolates tabs per context when switching projects and returning to a home page', () => {
    const ui = useUi.getState()
    ui.openWorkspace('tasks')
    ui.setLogTab({ kind: 'shell', id: 'home-shell' })
    ui.focusProject('next-project')
    expect(useUi.getState().projectId).toBe('next-project')
    expect(useUi.getState().activeContextKey).toContain('ws:next-project:')
    ui.setLogTab({ kind: 'shell', id: 'proj-shell' })
    ui.toggleWorkspace('tasks')
    expect(useUi.getState()).toMatchObject({ workspace: 'tasks', activeContextKey: 'home' })
    const layouts = useUi.getState().layouts
    const projKey = (Object.keys(layouts) as Array<keyof typeof layouts>).find((k) => k.startsWith('ws:next-project:'))!
    expect(Object.values(layouts[projKey].tabs).some((t) => t.kind === 'terminal' && t.shellId === 'proj-shell')).toBe(true)
  })

  it('tracks detached shell id independently while navigating home pages', () => {
    const ui = useUi.getState()
    ui.setDetachedShellId('shell-1')
    ui.openWorkspace('tasks')
    expect(useUi.getState()).toMatchObject({ workspace: 'tasks', detachedShellId: 'shell-1' })
  })

  it('resumes the last used shell from a hidden panel or a script log', () => {
    const shells = ['first', 'newest']
    expect(terminalShortcut(false, { kind: 'shell', id: 'first' }, 'first', shells)).toEqual({ kind: 'show', id: 'first' })
    expect(terminalShortcut(true, { kind: 'run', id: 'script' }, 'first', shells)).toEqual({ kind: 'show', id: 'first' })
  })

  it('hides an active shell, falls back if it was closed, and creates only when empty', () => {
    expect(terminalShortcut(true, { kind: 'shell', id: 'first' }, 'first', ['first'])).toEqual({ kind: 'hide' })
    expect(terminalShortcut(false, null, 'closed', ['first', 'newest'])).toEqual({ kind: 'show', id: 'newest' })
    expect(terminalShortcut(true, null, 'closed', [])).toEqual({ kind: 'create' })
  })

  it('cycles in visual order and wraps without dropping either group', () => {
    const tabs = [{ kind: 'shell', id: 'a' }, { kind: 'shell', id: 'b' }, { kind: 'run', id: 'c' }] as const
    expect(adjacentTerminalTab(tabs, tabs[0], -1)).toEqual(tabs[2])
    expect(adjacentTerminalTab(tabs, tabs[2], 1)).toEqual(tabs[0])
    expect(adjacentTerminalTab(tabs, null, 1)).toEqual(tabs[0])
    expect(adjacentTerminalTab([], null, 1)).toBeNull()
  })
})
