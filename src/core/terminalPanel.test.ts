import { describe, expect, it } from 'vitest'
import { adjacentTerminalTab, terminalShortcut } from '../renderer/src/terminalPanel'

describe('terminal panel navigation', () => {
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
