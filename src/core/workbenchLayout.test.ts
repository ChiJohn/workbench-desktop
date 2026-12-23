import { describe, expect, it } from 'vitest'
import {
  cleanupMissingProjectLayouts,
  closeTabInLayout,
  cycleTabInPane,
  emptyContextLayout,
  findTabContext,
  loadPersistedLayouts,
  moveTabToOtherPaneInLayout,
  openTabInLayout,
  projectIdFromContextKey,
  serializeLayouts,
  setSplitInLayout,
  workspaceContextKey,
  worktreePathKeyFromContextKey
} from '../shared/workbenchLayout'

describe('workbenchLayout', () => {
  it('opens, dedupes, and focuses tabs inside a worktree context', () => {
    const key = workspaceContextKey('p1', 'D:\\code\\repo\\')
    expect(key).toBe('ws:p1:d:/code/repo')

    let layout = emptyContextLayout(key)
    layout = openTabInLayout(layout, { kind: 'file', title: 'a.ts', projectId: 'p1', path: 'src/a.ts' })
    layout = openTabInLayout(layout, { kind: 'terminal', title: '终端 1', shellId: 's1', projectId: 'p1' })
    layout = openTabInLayout(layout, { kind: 'file', title: 'a.ts', projectId: 'p1', path: 'src/a.ts' })

    expect(layout.panes.primary.tabIds).toEqual(['file:p1:src/a.ts', 'term:s1'])
    expect(layout.panes.primary.activeTabId).toBe('file:p1:src/a.ts')
  })

  it('supports splitting, moving tabs between panes, and collapsing when a pane empties', () => {
    let layout = emptyContextLayout('ws:p1:d:/repo')
    layout = openTabInLayout(layout, { kind: 'terminal', title: '终端', shellId: 's1', projectId: 'p1' })
    layout = openTabInLayout(layout, { kind: 'diff', title: 'cart.ts', projectId: 'p1', path: 'src/cart.ts' })

    layout = setSplitInLayout(layout, 'row')
    expect(layout.splitDirection).toBe('row')
    expect(layout.panes.primary.tabIds).toEqual(['diff:p1:src/cart.ts'])
    expect(layout.panes.secondary.tabIds).toEqual(['term:s1'])

    layout = closeTabInLayout(layout, 'ws:p1:d:/repo', 'term:s1')
    expect(layout.splitDirection).toBe('none')
    expect(layout.panes.primary.tabIds).toEqual(['diff:p1:src/cart.ts'])

    layout = openTabInLayout(layout, { kind: 'changes', title: 'All Changes', projectId: 'p1' })
    layout = moveTabToOtherPaneInLayout(layout, 'changes:p1')
    expect(layout.splitDirection).toBe('row')
    expect(layout.focusedPaneId).toBe('secondary')
    expect(layout.panes.secondary.activeTabId).toBe('changes:p1')
  })

  it('restores home overview when the last home tab is closed and cycles tabs', () => {
    let layout = emptyContextLayout('home')
    layout = openTabInLayout(layout, { kind: 'page', page: 'tasks', title: '任务' })
    layout = cycleTabInPane(layout, 'primary', 1)
    expect(layout.panes.primary.activeTabId).toBe('page:home')

    layout = closeTabInLayout(layout, 'home', 'page:home')
    layout = closeTabInLayout(layout, 'home', 'page:tasks')
    expect(layout.panes.primary.tabIds).toEqual(['page:home'])
  })

  it('persists only restorable tabs and cleans up removed projects', () => {
    let layout = emptyContextLayout('ws:p1:d:/repo')
    layout = openTabInLayout(layout, { kind: 'terminal', title: '终端', shellId: 's1', projectId: 'p1' })
    layout = openTabInLayout(layout, { kind: 'file', title: 'a.ts', projectId: 'p1', path: 'a.ts' })

    const serialized = serializeLayouts('ws:p1:d:/repo', {
      home: emptyContextLayout('home'),
      'ws:p1:d:/repo': layout
    })
    const loaded = loadPersistedLayouts(JSON.stringify(serialized))
    expect(loaded.layouts['ws:p1:d:/repo'].panes.primary.tabIds).toEqual(['file:p1:a.ts'])
    expect(findTabContext(loaded.layouts, (t) => t.kind === 'file')?.contextKey).toBe('ws:p1:d:/repo')

    const cleaned = cleanupMissingProjectLayouts(loaded, new Set(['other']))
    expect(cleaned.activeContextKey).toBe('home')
    expect(cleaned.layouts['ws:p1:d:/repo']).toBeUndefined()
  })

  it('preserves full Windows drive-letter project ids when parsing and cleaning context keys', () => {
    const pid = 'd:\\job\\code\\flash-purchase-store-miniapp\\apps\\groupbuy'
    const wt = 'D:\\job\\code\\flash-purchase-store-miniapp\\apps\\groupBuy\\'
    const key = workspaceContextKey(pid, wt)
    expect(projectIdFromContextKey(key)).toBe(pid)
    expect(worktreePathKeyFromContextKey(key)).toBe('d:/job/code/flash-purchase-store-miniapp/apps/groupbuy')

    const cleaned = cleanupMissingProjectLayouts(
      { activeContextKey: key, layouts: { home: emptyContextLayout('home'), [key]: emptyContextLayout(key) } },
      new Set([pid])
    )
    expect(cleaned.activeContextKey).toBe(key)
    expect(cleaned.layouts[key]).toBeDefined()
  })
})