import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitService } from './gitService'

let root: string
const git = new GitService()

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString()

function initRepo(dir: string): void {
  sh(root, 'init', '-q', '-b', 'main', dir)
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'tester')
  sh(dir, 'config', 'commit.gpgsign', 'false')
}

function commit(dir: string, file: string, message: string): void {
  writeFileSync(join(dir, file), message)
  sh(dir, 'add', '.')
  sh(dir, 'commit', '-q', '-m', message)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-git-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('GitService', () => {
  it('reports null lastCommit for an empty repository', async () => {
    const repo = join(root, 'empty')
    initRepo(repo)
    expect(await git.status(repo)).toEqual({
      branch: 'main',
      upstream: null,
      ahead: 0,
      behind: 0,
      changes: 0,
      lastCommit: null
    })
  })

  it('reports changes and the last commit', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'feat: 初始化')
    writeFileSync(join(repo, 'a.txt'), 'changed')
    writeFileSync(join(repo, 'b.txt'), 'new')
    const status = await git.status(repo)
    expect(status.changes).toBe(2)
    expect(status.lastCommit).toMatchObject({ subject: 'feat: 初始化' })
    expect(status.lastCommit!.timestamp).toBeGreaterThan(Date.now() - 60_000)
  })

  it('creates, lists and switches branches', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await git.createBranch(repo, 'feature/x', 'main')
    expect(await git.branches(repo)).toEqual({ current: 'feature/x', local: ['feature/x', 'main'], remote: [] })
    await git.checkout(repo, 'main')
    expect((await git.status(repo)).branch).toBe('main')
  })

  it('creates a branch from a specified local start point', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'on main')
    await git.createBranch(repo, 'base', 'main')
    commit(repo, 'b.txt', 'on base')
    await git.checkout(repo, 'main')
    await git.createBranch(repo, 'feature/from-base', 'base')
    expect((await git.status(repo)).branch).toBe('feature/from-base')
    const tip = sh(repo, 'rev-parse', 'feature/from-base').trim()
    const baseTip = sh(repo, 'rev-parse', 'base').trim()
    const mainTip = sh(repo, 'rev-parse', 'main').trim()
    expect(tip).toBe(baseTip)
    expect(tip).not.toBe(mainTip)
  })

  it('creates a project worktree outside the checkout and removes it without deleting its branch', async () => {
    const repo = join(root, 'repo')
    const cwd = join(root, '项目工作树')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await expect(git.createProjectWorktree(repo, { cwd: join(repo, 'nested'), branch: 'nested', baseRef: 'refs/heads/main' }))
      .rejects.toThrow('不能位于')
    await git.createProjectWorktree(repo, { cwd, branch: 'project/feature', baseRef: 'refs/heads/main' })
    expect(await git.status(cwd)).toMatchObject({ branch: 'project/feature' })
    await git.removeProjectWorktree(repo, cwd, [repo])
    expect(existsSync(cwd)).toBe(false)
    expect((await git.branches(repo)).local).toContain('project/feature')
  })

  it('refuses removal of registered directories and worktrees with local files', async () => {
    const repo = join(root, 'repo')
    const cwd = join(root, 'linked')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'worktree', 'add', '-b', 'feature', cwd)
    await expect(git.removeProjectWorktree(repo, repo, [])).rejects.toThrow('主工作树')
    await expect(git.removeProjectWorktree(repo, cwd, [cwd])).rejects.toThrow('正在使用')
    writeFileSync(join(cwd, 'local.txt'), 'unsaved')
    await expect(git.removeProjectWorktree(repo, cwd, [])).rejects.toThrow('本地改动')
    expect(existsSync(join(cwd, 'local.txt'))).toBe(true)
  })

  it('does not open a foreign directory or remove ignored local data', async () => {
    const repo = join(root, 'repo')
    const cwd = join(root, 'linked')
    const foreign = join(root, 'foreign')
    initRepo(repo)
    initRepo(foreign)
    commit(repo, '.gitignore', 'local.env')
    sh(repo, 'worktree', 'add', '-b', 'feature', cwd)
    writeFileSync(join(cwd, 'local.env'), 'local configuration')
    await expect(git.requireWorktree(repo, foreign)).rejects.toThrow('不属于此项目')
    await expect(git.removeProjectWorktree(repo, cwd, [])).rejects.toThrow('含忽略项')
    expect(existsSync(join(cwd, 'local.env'))).toBe(true)
  })

  it('prunes a worktree whose .git file was deleted externally when force is enabled', async () => {
    const repo = join(root, 'repo')
    const cwd = join(root, 'stale')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'worktree', 'add', '-b', 'stale-feat', cwd)
    rmSync(join(cwd, '.git'), { force: true })
    await expect(git.removeProjectWorktree(repo, cwd, [])).rejects.toMatchObject({ code: 'WORKTREE_PRUNABLE' })
    const res = await git.removeProjectWorktree(repo, cwd, [], { force: true })
    expect(res.deletedBranch).toBeNull()
    expect(res.warning).toContain('残留目录')
    expect(existsSync(cwd)).toBe(true)
    const listed = await git.worktrees(repo)
    expect(listed.some((t) => t.path.toLowerCase().includes('stale'))).toBe(false)
  })

  it('lists remote branches and checks one out as a local tracking branch', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'remote', 'add', 'origin', remote)
    sh(repo, 'push', '-q', '-u', 'origin', 'main')
    sh(repo, 'switch', '-q', '-c', 'topic')
    commit(repo, 'b.txt', 'topic')
    sh(repo, 'push', '-q', '-u', 'origin', 'topic')
    sh(repo, 'switch', '-q', 'main')
    sh(repo, 'branch', '-q', '-D', 'topic')

    const listed = await git.branches(repo)
    expect(listed.local).toEqual(['main'])
    expect(listed.remote).toEqual(expect.arrayContaining(['origin/main', 'origin/topic']))
    expect(listed.remote).not.toContain('origin/HEAD')

    await git.checkout(repo, 'origin/topic')
    expect((await git.status(repo)).branch).toBe('topic')
    expect((await git.status(repo)).upstream).toBe('origin/topic')
  })

  it('merges one local branch into another and switches to the target first', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'on main')
    await git.createBranch(repo, 'feature', 'main')
    commit(repo, 'b.txt', 'on feature')
    await git.merge(repo, 'feature', 'main')
    expect((await git.status(repo)).branch).toBe('main')
    expect(readFileSync(join(repo, 'b.txt'), 'utf8')).toBe('on feature')
  })

  it('merges a remote branch into a local branch', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'remote', 'add', 'origin', remote)
    sh(repo, 'push', '-q', '-u', 'origin', 'main')
    sh(repo, 'switch', '-q', '-c', 'topic')
    commit(repo, 'b.txt', 'topic')
    sh(repo, 'push', '-q', 'origin', 'topic')
    sh(repo, 'switch', '-q', 'main')
    sh(repo, 'branch', '-q', '-D', 'topic')
    await git.merge(repo, 'origin/topic', 'main')
    expect(readFileSync(join(repo, 'b.txt'), 'utf8')).toBe('topic')
    expect((await git.status(repo)).branch).toBe('main')
  })

  it('cancels a merge that conflicts and stays on the target', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'base')
    await git.createBranch(repo, 'feature', 'main')
    writeFileSync(join(repo, 'a.txt'), 'feature')
    sh(repo, 'add', '.')
    sh(repo, 'commit', '-q', '-m', 'feature edit')
    await git.checkout(repo, 'main')
    writeFileSync(join(repo, 'a.txt'), 'main')
    sh(repo, 'add', '.')
    sh(repo, 'commit', '-q', '-m', 'main edit')
    await expect(git.merge(repo, 'feature', 'main')).rejects.toMatchObject({
      code: 'GIT_FAILED',
      message: expect.stringContaining('已取消这次合并')
    })
    expect((await git.status(repo)).branch).toBe('main')
    expect(existsSync(join(repo, '.git', 'MERGE_HEAD'))).toBe(false)
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('main')
  })

  it('refuses to merge a branch into itself, a missing branch, or a dirty worktree', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await git.createBranch(repo, 'feature', 'main')
    await git.checkout(repo, 'main')
    await expect(git.merge(repo, 'main', 'main')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
    await expect(git.merge(repo, 'missing', 'main')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
    await expect(git.merge(repo, 'feature', 'missing')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
    writeFileSync(join(repo, 'a.txt'), 'dirty')
    await expect(git.merge(repo, 'feature', 'main')).rejects.toMatchObject({ code: 'DIRTY_WORKTREE' })
    expect((await git.status(repo)).branch).toBe('main')
  })

  it('refuses to switch branches with uncommitted tracked changes', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await git.createBranch(repo, 'other', 'main')
    await git.checkout(repo, 'main')
    writeFileSync(join(repo, 'a.txt'), 'dirty')
    await expect(git.checkout(repo, 'other')).rejects.toMatchObject({ code: 'DIRTY_WORKTREE' })
    expect((await git.status(repo)).branch).toBe('main')
  })

  it('allows switching when only untracked files exist', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await git.createBranch(repo, 'other', 'main')
    writeFileSync(join(repo, 'new.txt'), 'untracked')
    await git.checkout(repo, 'main')
    expect((await git.status(repo)).branch).toBe('main')
  })

  it('rejects branch names that look like options', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    await expect(git.createBranch(repo, '-D', 'main')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
    await expect(git.createBranch(repo, 'ok', '-D')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
    await expect(git.checkout(repo, '  ')).rejects.toMatchObject({ code: 'INVALID_BRANCH' })
  })

  it('fails when start point does not exist', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    await expect(git.createBranch(repo, 'feature/x', 'missing')).rejects.toMatchObject({ code: 'GIT_FAILED' })
  })

  it('surfaces git errors as GIT_FAILED with stderr detail', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    const err = await git.checkout(repo, 'does-not-exist').catch((e) => e)
    expect(err).toMatchObject({ code: 'GIT_FAILED' })
    expect(err.detail).toBeTruthy()
  })

  it('tracks ahead/behind against a remote and fast-forwards on pull', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const a = join(root, 'a')
    const b = join(root, 'b')
    initRepo(a)
    commit(a, 'a.txt', 'init')
    sh(a, 'remote', 'add', 'origin', remote)
    sh(a, 'push', '-q', '-u', 'origin', 'main')
    sh(root, 'clone', '-q', remote, b)
    sh(b, 'config', 'user.email', 't@example.com')
    sh(b, 'config', 'user.name', 'tester')
    commit(b, 'b.txt', 'from b')
    sh(b, 'push', '-q')

    await git.fetch(a)
    expect(await git.status(a)).toMatchObject({ upstream: 'origin/main', ahead: 0, behind: 1 })
    await git.pull(a)
    expect(await git.status(a)).toMatchObject({ behind: 0, lastCommit: expect.objectContaining({ subject: 'from b' }) })
  })

  it('pushes the current branch to its upstream', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'remote', 'add', 'origin', remote)
    sh(repo, 'push', '-q', '-u', 'origin', 'main')
    commit(repo, 'b.txt', 'local')
    expect(await git.status(repo)).toMatchObject({ ahead: 1 })
    await git.push(repo)
    expect(await git.status(repo)).toMatchObject({ ahead: 0, behind: 0, lastCommit: expect.objectContaining({ subject: 'local' }) })
  })

  it('publishes the current branch and sets upstream when none exists', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    sh(repo, 'remote', 'add', 'origin', remote)
    sh(repo, 'push', '-q', '-u', 'origin', 'main')
    sh(repo, 'switch', '-c', 'feat')
    commit(repo, 'b.txt', 'feat')
    expect(await git.status(repo)).toMatchObject({ branch: 'feat', upstream: null, ahead: 0 })
    await git.push(repo)
    expect(await git.status(repo)).toMatchObject({ branch: 'feat', upstream: 'origin/feat', ahead: 0, behind: 0 })
  })

  it('reads a file from a remote-tracking branch', async () => {
    const remote = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', remote)
    const repo = join(root, 'repo')
    initRepo(repo)
    writeFileSync(join(repo, '.cnb.yml'), 'main:\n  api_trigger:\n    - stages: []\n')
    sh(repo, 'add', '.')
    sh(repo, 'commit', '-q', '-m', 'config')
    sh(repo, 'remote', 'add', 'origin', remote)
    sh(repo, 'push', '-q', '-u', 'origin', 'main')
    const shown = await git.showFile(repo, 'origin/main', '.cnb.yml')
    expect(shown).toMatchObject({ text: expect.stringContaining('api_trigger') })
    expect(await git.showFile(repo, 'origin/missing', '.cnb.yml')).toEqual({ missing: 'rev' })
  })

  it('pushes, lists, pops and drops stashes including untracked files', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'a.txt', 'init')
    writeFileSync(join(repo, 'a.txt'), 'modified')
    writeFileSync(join(repo, 'new.txt'), 'untracked')

    await git.stashPush(repo, '临时切分支修bug')
    expect((await git.changes(repo)).length).toBe(0)

    const list = await git.stashes(repo)
    expect(list.length).toBe(1)
    expect(list[0]).toMatchObject({ index: 0, ref: 'stash@{0}' })
    expect(list[0].message).toContain('临时切分支修bug')

    await git.stashPop(repo, 0)
    expect((await git.stashes(repo)).length).toBe(0)
    expect((await git.changes(repo)).map((c) => c.path).sort()).toEqual(['a.txt', 'new.txt'])

    await git.stashPush(repo, '准备丢弃')
    await git.stashDrop(repo, 0)
    expect((await git.stashes(repo)).length).toBe(0)
  })

  it('previews diff and commits files when repoPath is a monorepo subdirectory', async () => {
    const repo = join(root, 'mono')
    initRepo(repo)
    const sub = join(repo, 'apps', 'travel')
    sh(repo, 'config', 'core.autocrlf', 'false')
    writeFileSync(join(repo, 'README.md'), 'root\n')
    sh(repo, 'add', '.')
    sh(repo, 'commit', '-q', '-m', 'init')

    const { mkdirSync } = await import('node:fs')
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, 'page.tsx'), 'export const v = 1\n')
    sh(repo, 'add', '.')
    sh(repo, 'commit', '-q', '-m', 'add travel')

    writeFileSync(join(sub, 'page.tsx'), 'export const v = 2\n')
    writeFileSync(join(sub, 'new.ts'), 'export const n = true\n')

    const changes = await git.changes(sub)
    expect(changes.map((c) => c.path).sort()).toEqual(['apps/travel/new.ts', 'apps/travel/page.tsx'])

    const trackedDiff = await git.diff(sub, 'apps/travel/page.tsx')
    expect(trackedDiff).toContain('+export const v = 2')

    const untrackedDiff = await git.diff(sub, 'apps/travel/new.ts')
    expect(untrackedDiff).toContain('+export const n = true')

    const hash = await git.commitFiles(sub, ['apps/travel/page.tsx', 'apps/travel/new.ts'], 'feat: 子目录提交')
    expect(hash).toMatch(/^[0-9a-f]+$/)
    expect((await git.changes(sub)).length).toBe(0)
  })

  it('discards modified tracked files, staged new files, and untracked files', async () => {
    const repo = join(root, 'repo')
    initRepo(repo)
    commit(repo, 'tracked.txt', 'original')

    writeFileSync(join(repo, 'tracked.txt'), 'dirty')
    writeFileSync(join(repo, 'staged-new.txt'), 'staged')
    sh(repo, 'add', 'staged-new.txt')
    writeFileSync(join(repo, 'untracked.txt'), 'temp')

    expect((await git.changes(repo)).length).toBe(3)
    await git.discardFiles(repo, ['tracked.txt', 'staged-new.txt', 'untracked.txt'])
    expect(await git.changes(repo)).toEqual([])
  })
})
