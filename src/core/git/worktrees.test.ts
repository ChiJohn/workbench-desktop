import { describe, expect, it } from 'vitest'
import { parseWorktreeList, pickWorktree } from './worktrees'

const PORCELAIN = `worktree D:/job/code/app
HEAD abc
branch refs/heads/main

worktree D:/job/code/app-pay
HEAD def
branch refs/heads/feat/pay

worktree D:/job/code/app-detached
HEAD ghi
detached

worktree D:/job/code/app.git
HEAD jkl
bare
`

describe('parseWorktreeList', () => {
  it('reads the main checkout, a linked worktree, and a detached one', () => {
    expect(parseWorktreeList(PORCELAIN)).toEqual([
      { path: 'D:/job/code/app', branch: 'main', detached: false, bare: false },
      { path: 'D:/job/code/app-pay', branch: 'feat/pay', detached: false, bare: false },
      { path: 'D:/job/code/app-detached', branch: null, detached: true, bare: false }
    ])
  })
})

describe('pickWorktree', () => {
  const trees = parseWorktreeList(PORCELAIN)

  it('keeps the registered repo when nothing is selected', () => {
    expect(pickWorktree('D:\\job\\code\\app', null, trees)).toBe('D:\\job\\code\\app')
  })

  it('accepts a listed worktree and ignores slash and case', () => {
    expect(pickWorktree('D:\\job\\code\\app', 'd:/job/code/app-pay/', trees)).toBe('D:/job/code/app-pay')
  })

  it('falls back when the saved directory is gone', () => {
    expect(pickWorktree('D:\\job\\code\\app', 'D:/missing', trees)).toBe('D:\\job\\code\\app')
  })
})
