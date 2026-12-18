import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { multicaWorktreeKey } from '../../shared/aiTerminal'
import { GitService } from '../git/gitService'
import { TerminalBindingStore, TerminalTargetService } from './terminalTarget'

let dir: string
let repoPath: string
let pathA: string
let pathB: string
let file: string
const project = () => ({ id: 'app', repoPath })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' })
const service = () => new TerminalTargetService(new GitService(), new TerminalBindingStore(file), join(dir, 'managed'))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-terminal-target-'))
  repoPath = join(dir, 'repo')
  pathA = join(dir, 'task-a')
  pathB = join(dir, 'task-b')
  file = join(dir, 'bindings.json')
  git(dir, 'init', '-b', 'main', repoPath)
  git(repoPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'init')
  git(repoPath, 'worktree', 'add', '-b', 'task/a', pathA)
  git(repoPath, 'worktree', 'add', '-b', 'task/b', pathB)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('terminal task targets', () => {
  it('previews the current project directory and shows dirty and occupied worktrees', async () => {
    const targets = service()
    writeFileSync(join(pathA, 'draft.txt'), 'draft')
    const target = await targets.prepare(project(), { mode: 'worktree', cwd: pathA, branch: 'task/a' }, null, 'A')
    targets.save('A', target)
    const result = await targets.options(project(), pathB, 'in_place', 'B')
    expect(result.inPlace?.branch).toBe('task/b')
    expect(result.worktrees.find((tree) => tree.branch === 'task/a')).toMatchObject({
      changes: 1,
      occupiedBy: ['A']
    })
  })

  it('persists independent targets and continues after the project view switches', async () => {
    const targets = service()
    const a = await targets.prepare(project(), { mode: 'worktree', cwd: pathA, branch: 'task/a' }, null, 'A')
    const b = await targets.prepare(project(), { mode: 'worktree', cwd: pathB, branch: 'task/b' }, null, 'B')
    targets.save('A', a)
    targets.save('B', b)
    const reopened = service()
    await expect(reopened.prepare(project(), { mode: 'bound' }, pathB, 'A')).resolves.toEqual(a)
    await expect(reopened.prepare(project(), { mode: 'bound' }, pathA, 'B')).resolves.toEqual(b)
    await expect(reopened.prepare(project(), { mode: 'worktree', cwd: pathB, branch: 'task/b' }, null, 'A'))
      .rejects.toThrow('已有执行目录')
  })

  it('rejects a stale in-place preview instead of launching in a different directory', async () => {
    await expect(service().prepare(project(), { mode: 'in_place', cwd: pathA, branch: 'task/a' }, pathB))
      .rejects.toThrow('已变化')
  })

  it('rejects a removed binding and allows an explicit replacement', async () => {
    const targets = service()
    targets.save('A', await targets.prepare(project(), { mode: 'worktree', cwd: pathA, branch: 'task/a' }, null, 'A'))
    git(repoPath, 'worktree', 'remove', pathA)
    await expect(targets.prepare(project(), { mode: 'bound' }, pathB, 'A')).rejects.toThrow('重新选择')
    const replacement = await targets.prepare(project(), { mode: 'worktree', cwd: pathB, branch: 'task/b', rebind: true }, null, 'A')
    expect(replacement.branch).toBe('task/b')
  })

  it('rejects a bound directory that switched branches', async () => {
    const targets = service()
    targets.save('A', await targets.prepare(project(), { mode: 'worktree', cwd: pathA, branch: 'task/a' }, null, 'A'))
    git(pathA, 'switch', '-c', 'other')
    await expect(targets.prepare(project(), { mode: 'bound' }, null, 'A')).rejects.toThrow('分支')
  })

  it('rejects directories from another repository even when the branch name matches', async () => {
    const foreign = join(dir, 'foreign')
    git(dir, 'init', '-b', 'main', foreign)
    await expect(service().prepare(project(), { mode: 'worktree', cwd: foreign, branch: 'main' }, null))
      .rejects.toThrow('重新选择')
  })

  it('creates from the chosen ref without switching the registered checkout and saves before launch', async () => {
    git(pathA, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'base')
    const targets = service()
    const plan = (await targets.options(project(), undefined, 'in_place', 'bug:123')).creation!
    const created = await targets.prepare(project(), {
      mode: 'create', cwd: plan.cwd, branch: plan.branch, baseRef: 'refs/heads/task/a'
    }, null, 'bug:123')
    expect(git(created.cwd, 'rev-parse', 'HEAD').toString()).toBe(git(pathA, 'rev-parse', 'HEAD').toString())
    expect(git(repoPath, 'branch', '--show-current').toString().trim()).toBe('main')
    // Simulate launcher failure: a later instance can resume the same directory without a second add.
    await expect(service().prepare(project(), { mode: 'bound' }, pathB, 'bug:123')).resolves.toEqual(created)
  })

  it('does not replace an existing branch when creating a worktree', async () => {
    const targets = service()
    const plan = (await targets.options(project(), undefined, 'in_place', 'bug:124')).creation!
    await expect(targets.prepare(project(), {
      mode: 'create', cwd: plan.cwd, branch: 'task/a', baseRef: 'refs/heads/main'
    }, null, 'bug:124')).rejects.toThrow('已存在')
    expect(targets.binding('bug:124')).toBeNull()
  })

  it('prepares an independent Multica worktree and can reuse it after failed dispatch', async () => {
    const targets = service()
    const tapdKey = 'bug:125'
    const key = multicaWorktreeKey(tapdKey)
    const plan = (await targets.options(project(), undefined, 'in_place', key)).creation!
    expect(plan.branch).toBe('task/multica-125')
    const prepared = await targets.prepare(project(), {
      mode: 'create', cwd: plan.cwd, branch: plan.branch, baseRef: 'refs/heads/task/a'
    }, null, key)
    expect(service().binding(tapdKey)).toBeNull()
    await expect(service().prepare(project(), { mode: 'bound' }, pathB, key)).resolves.toEqual(prepared)
  })

  it('can check out an existing local branch without creating another branch', async () => {
    git(repoPath, 'branch', 'feature/existing')
    const targets = service()
    const plan = (await targets.options(project(), undefined, 'in_place', 'bug:126')).creation!
    const prepared = await targets.prepare(project(), {
      mode: 'create', cwd: plan.cwd, branch: 'feature/existing', baseRef: 'refs/heads/feature/existing', checkoutExisting: true
    }, null, 'bug:126')
    expect(prepared.branch).toBe('feature/existing')
    expect(git(repoPath, 'branch', '--list', plan.branch).toString()).toBe('')
    expect(git(repoPath, 'branch', '--show-current').toString().trim()).toBe('main')
  })

  it('rejects direct checkout of a branch already in use', async () => {
    const targets = service()
    const plan = (await targets.options(project(), undefined, 'in_place', 'bug:127')).creation!
    expect(plan.checkedOutBranches).toContain('task/a')
    await expect(targets.prepare(project(), {
      mode: 'create', cwd: plan.cwd, branch: 'task/a', baseRef: 'refs/heads/task/a', checkoutExisting: true
    }, null, 'bug:127')).rejects.toThrow('已在其他工作树')
  })
})
