import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyWorktreeSharedPaths, cleanWorktreeSharedPaths, normalizeSharedPaths } from './worktreeShared'

let dir: string
let mainRepo: string
let worktree: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-shared-'))
  mainRepo = join(dir, 'main')
  worktree = join(dir, 'wt')
  mkdirSync(mainRepo, { recursive: true })
  mkdirSync(worktree, { recursive: true })
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('normalizeSharedPaths', () => {
  it('filters traversal, absolute paths, .git and duplicates', () => {
    expect(
      normalizeSharedPaths([
        ' ./node_modules/ ',
        'node_modules',
        '../outside',
        'C:\\Windows',
        '/etc/passwd',
        '.git/config',
        'apps/web/.env.local'
      ])
    ).toEqual(['node_modules', 'apps/web/.env.local'])
  })
})

describe('applyWorktreeSharedPaths', () => {
  it('links directories, copies files, and skips missing or existing entries', () => {
    mkdirSync(join(mainRepo, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(mainRepo, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1')
    mkdirSync(join(mainRepo, 'apps', 'web'), { recursive: true })
    writeFileSync(join(mainRepo, 'apps', 'web', '.env.local'), 'KEY=1')
    writeFileSync(join(mainRepo, 'keep.env'), 'MAIN=1')
    writeFileSync(join(worktree, 'keep.env'), 'WT=1')

    const result = applyWorktreeSharedPaths(mainRepo, worktree, [
      'node_modules',
      'apps/web/.env.local',
      'keep.env',
      'missing.env'
    ])

    expect(result.linked).toEqual(['node_modules', 'apps/web/.env.local'])
    expect(result.skipped).toEqual([
      { path: 'keep.env', reason: '目标已存在' },
      { path: 'missing.env', reason: '主仓库不存在' }
    ])
    expect(lstatSync(join(worktree, 'node_modules')).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(worktree, 'node_modules', 'pkg', 'index.js'), 'utf8')).toBe('module.exports = 1')
    expect(readFileSync(join(worktree, 'apps', 'web', '.env.local'), 'utf8')).toBe('KEY=1')
    expect(readFileSync(join(worktree, 'keep.env'), 'utf8')).toBe('WT=1')
  })

  it('unlinks junctions and unmodified copies without touching main repo or edited files', () => {
    mkdirSync(join(mainRepo, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(mainRepo, 'node_modules', 'pkg', 'index.js'), 'KEEP')
    writeFileSync(join(mainRepo, '.env.local'), 'A=1')
    writeFileSync(join(mainRepo, '.env.edited'), 'MAIN=1')

    applyWorktreeSharedPaths(mainRepo, worktree, ['node_modules', '.env.local', '.env.edited'])
    writeFileSync(join(worktree, '.env.edited'), 'MODIFIED=2')

    const cleaned = cleanWorktreeSharedPaths(mainRepo, worktree, ['node_modules', '.env.local', '.env.edited'])
    expect(cleaned).toEqual(['node_modules', '.env.local'])
    expect(readFileSync(join(mainRepo, 'node_modules', 'pkg', 'index.js'), 'utf8')).toBe('KEEP')
    expect(readFileSync(join(worktree, '.env.edited'), 'utf8')).toBe('MODIFIED=2')
    expect(() => lstatSync(join(worktree, 'node_modules'))).toThrow()
    expect(() => lstatSync(join(worktree, '.env.local'))).toThrow()
  })
})
