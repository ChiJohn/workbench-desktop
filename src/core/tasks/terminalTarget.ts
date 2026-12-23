import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dirsMatch } from '../../shared/aiTerminal'
import type {
  GitWorktree, Project, TerminalExecutionMode, TerminalTarget, TerminalTargetOption,
  TerminalTargetOptions, TerminalTargetSelection, TerminalTaskBinding
} from '../../shared/types'
import { mapLimit } from '../concurrency'
import type { GitService } from '../git/gitService'
import { pickWorktree } from '../git/worktrees'
import { applyWorktreeSharedPaths } from '../git/worktreeShared'
import { AppError } from '../result'

/** Machine-local: never restored from or backed up to the Vault. */
export class TerminalBindingStore {
  constructor(private readonly file: string) {}

  list(): Map<string, TerminalTaskBinding> {
    let json: string
    try {
      json = readFileSync(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map()
      throw error
    }
    return new Map(Object.entries(JSON.parse(json) as Record<string, TerminalTaskBinding>))
  }

  save(key: string, value: TerminalTaskBinding): void {
    const bindings = this.list().set(key, value)
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(bindings), null, 2), 'utf8')
    renameSync(tmp, this.file)
  }
}

type RegisteredProject = Pick<Project, 'id' | 'repoPath'>

function sameDirectory(left: string, right: string): boolean {
  return process.platform === 'win32' ? dirsMatch(left, right) : left.replace(/\/+$/, '') === right.replace(/\/+$/, '')
}

export class TerminalTargetService {
  constructor(
    private readonly git: Pick<GitService, 'status' | 'worktrees' | 'commonDir' | 'branches' | 'addWorktree'>,
    private readonly bindings: TerminalBindingStore,
    private readonly managedRoot: string,
    private readonly sharedPathsFor?: (projectId: string) => readonly string[] | undefined
  ) {}

  binding(key: string | undefined): TerminalTaskBinding | null {
    return key ? this.bindings.list().get(key) ?? null : null
  }

  boundDirectories(): string[] {
    return [...this.bindings.list().values()].map((binding) => binding.cwd)
  }

  save(key: string, target: TerminalTaskBinding): void {
    this.bindings.save(key, target)
  }

  async options(
    project: RegisteredProject,
    viewedPath: string | undefined,
    defaultMode: TerminalExecutionMode,
    key?: string
  ): Promise<TerminalTargetOptions> {
    const { trees, repoPath, gitCommonDir } = await this.repository(project)
    const inPlacePath = pickWorktree(repoPath, viewedPath, trees)
    const bindings = [...this.bindings.list()]
    const option = async (path: string): Promise<TerminalTargetOption> => {
      const { target, changes } = await this.inspect(path, gitCommonDir)
      const occupiedBy = bindings
        .filter(([id, bound]) => id !== key && sameDirectory(bound.cwd, target.cwd))
        .map(([id]) => id)
      return { ...target, changes, occupiedBy }
    }
    const [inPlace, worktrees, refs] = await Promise.all([
      option(inPlacePath).catch(() => null),
      mapLimit(trees, 4, (tree) => option(tree.path).catch(() => null)),
      key ? this.git.branches(repoPath).catch(() => null) : null
    ])
    const creation = key && refs ? {
      ...this.creationPlan(project.id, key),
      baseRefs: [
        ...refs.local.map((ref) => `refs/heads/${ref}`),
        ...refs.remote.map((ref) => `refs/remotes/${ref}`)
      ],
      suggestedBase: inPlace?.branch ? `refs/heads/${inPlace.branch}` : '',
      checkedOutBranches: trees.flatMap((tree) => tree.branch ? [tree.branch] : [])
    } : undefined
    return { defaultMode, inPlace, worktrees: worktrees.filter((tree) => tree !== null), creation }
  }

  async prepare(
    project: RegisteredProject,
    selection: TerminalTargetSelection,
    viewedPath: string | null | undefined,
    key?: string
  ): Promise<TerminalTaskBinding> {
    const bound = this.binding(key)
    if (selection.mode === 'bound') {
      if (!bound) throw new AppError('TERMINAL_UNBOUND', '此任务没有执行目录，请重新选择')
      return this.verify(project, bound)
    }
    if (bound && !selection.rebind) throw new AppError('TERMINAL_ALREADY_BOUND', '任务已有执行目录，请选择继续或明确更换目录')
    const { trees, repoPath, gitCommonDir } = await this.repository(project)
    if (selection.mode === 'create') {
      if (!key) throw new AppError('TERMINAL_TASK_REQUIRED', '只有有固定编号的 TAPD 任务可以新建工作树')
      const { cwd } = this.creationPlan(project.id, key)
      if (!sameDirectory(cwd, selection.cwd)) throw new AppError('TERMINAL_TARGET_CHANGED', '目标目录已变化，请刷新后重试')
      if (existsSync(cwd)) throw new AppError('TERMINAL_PATH_EXISTS', '任务工作树目录已存在，请使用已有工作树')
      const branch = selection.branch.trim()
      if (selection.checkoutExisting && trees.some((tree) => tree.branch === branch)) {
        throw new AppError('TERMINAL_BRANCH_IN_USE', `分支「${branch}」已在其他工作树中检出，请使用已有工作树或选择其他分支`)
      }
      mkdirSync(dirname(cwd), { recursive: true })
      await this.git.addWorktree(repoPath, cwd, branch, selection.baseRef, selection.checkoutExisting)
      applyWorktreeSharedPaths(repoPath, cwd, this.sharedPathsFor?.(project.id))
      const { target } = await this.inspect(cwd, gitCommonDir)
      this.checkRevision(target, { cwd, branch })
      const created: TerminalTaskBinding = { ...target, projectId: project.id, repoPath, gitCommonDir, mode: 'worktree' }
      this.save(key, created)
      return created
    }
    let path: string
    if (selection.mode === 'in_place') {
      path = pickWorktree(repoPath, viewedPath, trees)
    } else {
      path = this.listedPath(selection.cwd, trees) ?? this.missing()
    }
    const { target } = await this.inspect(path, gitCommonDir)
    if (!sameDirectory(target.cwd, selection.cwd)) {
      throw new AppError('TERMINAL_TARGET_CHANGED', '项目当前工作目录已变化，请刷新后重新选择')
    }
    this.checkRevision(target, selection)
    return { ...target, projectId: project.id, repoPath, gitCommonDir, mode: selection.mode }
  }

  /** Re-check the pinned directory, not the current project view, immediately before spawn. */
  async verify(project: RegisteredProject, bound: TerminalTaskBinding): Promise<TerminalTaskBinding> {
    if (project.id !== bound.projectId) return this.missing()
    const { trees, repoPath, gitCommonDir } = await this.repository(project)
    if (!sameDirectory(repoPath, bound.repoPath) || !sameDirectory(gitCommonDir, bound.gitCommonDir)) return this.missing()
    const path = sameDirectory(repoPath, bound.cwd) ? repoPath : this.listedPath(bound.cwd, trees)
    if (!path) return this.missing()
    const { target } = await this.inspect(path, gitCommonDir)
    if (!sameDirectory(target.cwd, bound.cwd)) return this.missing()
    this.checkRevision(target, bound)
    return bound
  }

  private async repository(project: RegisteredProject) {
    const repoPath = realpathSync(project.repoPath)
    const [trees, common] = await Promise.all([this.git.worktrees(repoPath), this.git.commonDir(repoPath)])
    return { repoPath, trees: trees.filter((tree) => existsSync(tree.path)), gitCommonDir: realpathSync(common) }
  }

  private creationPlan(projectId: string, key: string): { cwd: string; branch: string } {
    const id = key.split(':').at(-1)?.replace(/[^a-zA-Z0-9_-]/g, '').slice(-10) || 'task'
    const suffix = createHash('sha256').update(`${projectId}\0${key}`).digest('hex').slice(0, 10)
    const label = key.startsWith('multica:') ? `multica-${id}` : `tapd-${id}`
    return { cwd: join(this.managedRoot, `${label}-${suffix}`), branch: `task/${label}` }
  }

  private listedPath(cwd: string, trees: GitWorktree[]): string | undefined {
    // Resolve only the paths Git listed, never consult Git in a renderer-supplied path.
    return trees.find((tree) => {
      try {
        return sameDirectory(realpathSync(tree.path), cwd)
      } catch {
        return false
      }
    })?.path
  }

  private async inspect(path: string, gitCommonDir: string): Promise<{ target: TerminalTarget; changes: number }> {
    try {
      const cwd = realpathSync(path)
      const [status, common] = await Promise.all([this.git.status(cwd), this.git.commonDir(cwd)])
      if (!sameDirectory(realpathSync(common), gitCommonDir)) return this.missing()
      const { branch, changes, lastCommit } = status
      return { target: { cwd, branch, ...(branch === null && lastCommit && { detachedHead: lastCommit.hash }) }, changes }
    } catch {
      return this.missing()
    }
  }

  private checkRevision(actual: TerminalTarget, expected: TerminalTarget): void {
    if (actual.branch !== expected.branch || actual.detachedHead !== expected.detachedHead) {
      throw new AppError('TERMINAL_BRANCH_CHANGED', '执行目录的分支或分离 HEAD 已变化，请重新选择')
    }
  }

  private missing(): never {
    throw new AppError('TERMINAL_TARGET_MISSING', '执行目录已失效或不属于此仓库，请重新选择')
  }
}
