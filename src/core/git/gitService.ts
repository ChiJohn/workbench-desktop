import { existsSync } from 'node:fs'
import { lstat, readFile, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { dirsMatch } from '../../shared/aiTerminal'
import type {
  BranchList,
  CommitFileChange,
  GitStashEntry,
  HistoryPage,
  HistoryQuery,
  HistoryRefs,
  ProjectWorktreeCreate,
  RepoStatus,
  WorktreeChange
} from '../../shared/types'
import { execCommand } from '../exec'
import { AppError } from '../result'
import { parseBranchList, parseLastCommit, parseStatusV2 } from './parseStatus'
import { parseWorktreeList } from './worktrees'
import type { GitWorktree, ProjectWorktreeRemoveOptions, ProjectWorktreeRemoveResult, WorktreeSharedResult } from '../../shared/types'
import { applyWorktreeSharedPaths, cleanWorktreeSharedPaths } from './worktreeShared'

const QUICK_TIMEOUT = 10_000
const SWITCH_TIMEOUT = 30_000
const NETWORK_TIMEOUT = 60_000
/** 提交可能触发 husky / lint-staged */
const COMMIT_TIMEOUT = 120_000
const DIFF_MAX_BYTES = 400_000
const HISTORY_PAGE = 40

const GIT_ENV = {
  // 凭证缺失时直接失败，而不是卡住等待输入
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never'
}

/** `git status --porcelain=v1 -z`：重命名 / 复制条目后面紧跟一个原路径条目 */
export function parsePorcelainZ(out: string): WorktreeChange[] {
  const entries = out.split('\0')
  const result: WorktreeChange[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e.length < 4) continue
    const code = e.slice(0, 2)
    result.push({ path: e.slice(3), code })
    if (code.includes('R') || code.includes('C')) i++
  }
  return result
}

export interface GitCommit {
  hash: string
  /** 作者时间 ISO */
  time: string
  subject: string
  files: number
  insertions: number
  deletions: number
}

/** `--format=%x1e%H%x1f%aI%x1f%s --shortstat` */
export function parseLog(out: string): GitCommit[] {
  return out
    .split('\x1e')
    .filter((r) => r.trim())
    .map((record) => {
      const [head, ...rest] = record.split('\n')
      const [hash, time, subject] = head.split('\x1f')
      const stat = rest.join('\n')
      const num = (re: RegExp) => Number(re.exec(stat)?.[1] ?? 0)
      return {
        hash,
        time,
        subject: subject ?? '',
        files: num(/(\d+) files? changed/),
        insertions: num(/(\d+) insertions?\(\+\)/),
        deletions: num(/(\d+) deletions?\(-\)/)
      }
    })
}

export function parseStashList(out: string): GitStashEntry[] {
  return out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [ref = '', age = '', ...rest] = line.split('\0')
      const m = /stash@\{(\d+)\}/.exec(ref)
      return {
        index: m ? Number(m[1]) : 0,
        ref,
        age,
        message: rest.join('\0').trim()
      }
    })
}

function assertBranchName(name: string): void {
  if (!name.trim() || name.trim().startsWith('-')) {
    throw new AppError('INVALID_BRANCH', `非法的分支名：「${name}」`)
  }
}

function assertRev(ref: string): string {
  const name = ref.trim()
  if (!name || name.startsWith('-') || name.includes('..') || /[\s~^:?*[\]\\]/.test(name)) {
    throw new AppError('INVALID_REF', `不能查看这个引用：「${ref}」`)
  }
  return name
}

function assertPath(path: string | undefined): string | undefined {
  const name = path?.trim()
  if (!name) return undefined
  if (name.startsWith('-') || name.includes('\0') || name.split('/').includes('..')) {
    throw new AppError('INVALID_PATH', `不能查看这个路径：「${path}」`)
  }
  return name
}

function escapeAuthor(author: string): string {
  return author.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripPrefix(path: string, prefix: string): string {
  const norm = path.replace(/\\/g, '/')
  return prefix && norm.startsWith(prefix) ? norm.slice(prefix.length) : norm
}

export function parseHistory(out: string): HistoryPage['commits'] {
  return out
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash = '', short = '', time = '', author = '', parentsRaw = '', refsRaw = '', ...subject] =
        record.split('\x1f')
      const parents = parentsRaw.trim() ? parentsRaw.trim().split(/\s+/).filter(Boolean) : undefined
      const refs = refsRaw.trim() ? [refsRaw.trim()] : undefined
      // 兼容旧格式（无 parents/refs 列）
      if (subject.length === 0) {
        return {
          hash,
          short,
          time,
          author,
          subject: refsRaw ? `${parentsRaw}\x1f${refsRaw}` : parentsRaw
        }
      }
      return {
        hash,
        short,
        time,
        author,
        subject: subject.join('\x1f'),
        ...(parents ? { parents } : {}),
        ...(refs ? { refs } : {})
      }
    })
    .filter((commit) => commit.hash)
}

/** `git show -z --name-status`：普通文件是状态和路径，重命名再跟一个旧路径 */
export function parseNameStatus(out: string): CommitFileChange[] {
  const parts = out.split('\0').filter((part) => part.length > 0)
  const files: CommitFileChange[] = []
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i]
    if (!/^[AMDTURC]/.test(status)) continue
    if (status.startsWith('R') || status.startsWith('C')) {
      const oldPath = parts[++i]
      const path = parts[++i]
      if (path) files.push({ status: status[0], path, oldPath })
    } else {
      const path = parts[++i]
      if (path) files.push({ status: status[0], path })
    }
  }
  return files
}

export class GitService {
  constructor(private readonly gitBin = 'git') {}

  async status(repoPath: string): Promise<RepoStatus> {
    const [statusOut, logOut] = await Promise.all([
      this.run(repoPath, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch'], QUICK_TIMEOUT),
      // 空仓库没有提交时 git log 会失败
      this.run(repoPath, ['log', '-1', '--format=%h%x00%s%x00%ct'], QUICK_TIMEOUT).catch((e) => {
        if (e instanceof AppError && e.code === 'GIT_FAILED') return ''
        throw e
      })
    ])
    return { ...parseStatusV2(statusOut), lastCommit: parseLastCommit(logOut) }
  }

  async worktrees(repoPath: string): Promise<GitWorktree[]> {
    const out = await this.run(repoPath, ['worktree', 'list', '--porcelain'], QUICK_TIMEOUT)
    return parseWorktreeList(out)
  }

  private async worktreeDirectory(path: string): Promise<string> {
    return realpath(path).catch(() => resolve(path))
  }

  async requireWorktree(repoPath: string, cwd: string): Promise<string> {
    if (!isAbsolute(cwd)) throw new AppError('WORKTREE_MISSING', '请选择项目中的工作树')
    const target = await realpath(cwd).catch(() => null)
    if (target) {
      for (const tree of await this.worktrees(repoPath)) {
        if (!relative(await this.worktreeDirectory(tree.path), target)) {
          if (!relative(await realpath(await this.commonDir(repoPath)), await realpath(await this.commonDir(target)))) return target
          break
        }
      }
    }
    throw new AppError('WORKTREE_MISSING', '工作树目录已失效或不属于此项目，请刷新')
  }

  async createProjectWorktree(
    repoPath: string,
    input: ProjectWorktreeCreate,
    sharedPaths?: readonly string[]
  ): Promise<WorktreeSharedResult> {
    const path = input.cwd.trim()
    if (!isAbsolute(path) || /[\x00-\x1f]/.test(path) || path.endsWith(sep)) {
      throw new AppError('WORKTREE_PATH', '请输入新工作树的绝对路径')
    }
    const full = resolve(path)
    const parent = await realpath(dirname(full)).catch(() => null)
    if (!parent || !(await stat(parent)).isDirectory()) throw new AppError('WORKTREE_PATH', '请选择已存在的父目录')
    const cwd = join(parent, basename(full))
    for (const tree of await this.worktrees(repoPath)) {
      const location = await this.worktreeDirectory(tree.path)
      const inside = relative(location, cwd)
      if (!inside || (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))) {
        throw new AppError('WORKTREE_PATH', '新目录不能位于此仓库的已有工作树内')
      }
    }
    const exists = await lstat(cwd).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false
      throw error
    })
    if (exists) throw new AppError('WORKTREE_PATH', '目标目录已存在，请使用一个新目录')
    await this.addWorktree(repoPath, cwd, input.branch.trim(), input.baseRef, input.checkoutExisting)
    return applyWorktreeSharedPaths(repoPath, cwd, sharedPaths)
  }

  async removeProjectWorktree(
    repoPath: string,
    cwd: string,
    protectedPaths: string[],
    opts?: ProjectWorktreeRemoveOptions & { sharedPaths?: readonly string[] }
  ): Promise<ProjectWorktreeRemoveResult> {
    if (!isAbsolute(cwd)) throw new AppError('WORKTREE_MISSING', '请选择项目中的工作树')
    const trees = await this.worktrees(repoPath)
    const [main] = trees
    const resolvedInput = await this.worktreeDirectory(cwd)
    let listedIndex = -1
    for (let i = 0; i < trees.length; i++) {
      const treeDir = await this.worktreeDirectory(trees[i].path)
      if (!relative(treeDir, resolvedInput)) {
        listedIndex = i
        break
      }
    }
    const listed = listedIndex >= 0 ? trees[listedIndex] : undefined
    if (listed && (listed.prunable || !existsSync(join(resolvedInput, '.git')))) {
      if (!main || listedIndex === 0) throw new AppError('MAIN_WORKTREE', '不能移除主工作树')
      for (const path of protectedPaths) {
        const inside = relative(resolvedInput, await this.worktreeDirectory(path))
        if (!inside || (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))) {
          throw new AppError('WORKTREE_IN_USE', '有项目、任务或终端正在使用此目录，不能移除')
        }
      }
      if (!opts?.force) {
        throw new AppError('WORKTREE_PRUNABLE', '该工作树的 .git 链接已失效，请点「清理失效记录」或勾选「强制移除」')
      }
      const unlinked = cleanWorktreeSharedPaths(repoPath, resolvedInput, opts?.sharedPaths)
      await this.pruneWorktrees(repoPath)
      const stillListed = (await this.worktrees(repoPath)).some((t) => dirsMatch(t.path, listed.path))
      if (stillListed) {
        await this.runWorktreeRemove(repoPath, listed.path, true)
      }
      const warning = existsSync(resolvedInput)
        ? `已清理失效 git 记录；残留目录仍保留在磁盘上，如需释放空间请手动删除：${resolvedInput}`
        : undefined
      return { deletedBranch: null, unlinked, warning }
    }

    const target = await this.requireWorktree(repoPath, cwd)
    if (!main || !relative(await this.worktreeDirectory(main.path), target)) {
      throw new AppError('MAIN_WORKTREE', '不能移除主工作树')
    }
    for (const path of protectedPaths) {
      const inside = relative(target, await this.worktreeDirectory(path))
      if (!inside || (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))) {
        throw new AppError('WORKTREE_IN_USE', '有项目、任务或终端正在使用此目录，不能移除')
      }
    }
    const status = await this.status(target)
    const branchToDelete = opts?.deleteBranch ? status.branch : null
    // 总是先安全解链 junction / 未改动的共享文件，既避免正常移除被 --ignored 拦截，也防止 Windows --force 误触主仓库目录
    const unlinked = cleanWorktreeSharedPaths(repoPath, target, opts?.sharedPaths)
    if (!opts?.force) {
      if (!status.branch) throw new AppError('DETACHED_WORKTREE', '请先为分离 HEAD 保存本地分支，或勾选「强制移除」')
      const changes = await this.run(target, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal', '--ignored=matching'], QUICK_TIMEOUT)
      if (changes.trim()) throw new AppError('DIRTY_WORKTREE', '工作树含有本地改动或未跟踪文件（含忽略项），请先清理或勾选「强制移除」')
    }
    await this.runWorktreeRemove(repoPath, target, Boolean(opts?.force))

    let deletedBranch: string | null = null
    let warning: string | undefined
    if (branchToDelete) {
      try {
        await this.run(repoPath, ['branch', opts?.force ? '-D' : '-d', '--', branchToDelete], QUICK_TIMEOUT)
        deletedBranch = branchToDelete
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        warning = `工作树已移除，但删除分支「${branchToDelete}」失败：${msg}`
      }
    }
    return { deletedBranch, unlinked, warning }
  }

  private async runWorktreeRemove(repoPath: string, target: string, force: boolean): Promise<void> {
    const args = force
      ? ['-c', 'core.longpaths=true', 'worktree', 'remove', '--force', '--', target]
      : ['-c', 'core.longpaths=true', 'worktree', 'remove', '--', target]
    try {
      await this.run(repoPath, args, SWITCH_TIMEOUT)
    } catch (error) {
      const detail = error instanceof AppError ? (error.detail ?? '') : ''
      const msg = error instanceof Error ? `${error.message} ${detail}` : String(error)
      if (!force || !/filename too long/i.test(msg)) throw error
      // Windows git 即使开启 core.longpaths 仍可能在删除深层 pnpm node_modules 时报 Filename too long；
      // 此时已确认 target 非主工作树/非使用中且共享项已解链，用 Node rm（支持长路径且不递归 junction）兜底并 prune 记录。
      await rm(target, { recursive: true, force: true })
      await this.pruneWorktrees(repoPath).catch(() => undefined)
    }
  }

  /** 清理已被外部删除目录的失效 worktree 记录 */
  async pruneWorktrees(repoPath: string): Promise<string> {
    return (await this.run(repoPath, ['worktree', 'prune', '--verbose'], QUICK_TIMEOUT)).trim()
  }

  async addWorktree(repoPath: string, cwd: string, branch: string, baseRef: string, checkoutExisting = false): Promise<void> {
    assertBranchName(branch)
    await this.run(repoPath, ['check-ref-format', `refs/heads/${branch}`], QUICK_TIMEOUT)
    if (checkoutExisting) {
      if (baseRef !== `refs/heads/${branch}` || !(await this.refExists(repoPath, baseRef))) {
        throw new AppError('INVALID_REF', '请选择一个已有的本地分支')
      }
      await this.run(repoPath, ['worktree', 'add', '--no-guess-remote', '--', cwd, branch], SWITCH_TIMEOUT)
      return
    }
    if (!/^refs\/(?:heads|remotes)\/.+/.test(baseRef)) throw new AppError('INVALID_REF', '请选择一个已有的基分支')
    if (await this.refExists(repoPath, `refs/heads/${branch}`)) {
      throw new AppError('BRANCH_EXISTS', `分支「${branch}」已存在，请换个分支名或使用已有工作树`)
    }
    const ref = assertRev(baseRef)
    const head = (await this.run(repoPath, ['show-ref', '--verify', '--hash', ref], QUICK_TIMEOUT)).trim()
    await this.run(repoPath, ['worktree', 'add', '--no-track', '-b', branch, '--', cwd, head], SWITCH_TIMEOUT)
  }

  async fetch(repoPath: string): Promise<void> {
    await this.run(repoPath, ['fetch', '--prune'], NETWORK_TIMEOUT)
  }

  async pull(repoPath: string): Promise<void> {
    await this.run(repoPath, ['pull', '--ff-only'], NETWORK_TIMEOUT)
  }

  /** 推送到已有上游。没有上游时推到 origin 并记住跟踪，不使用 --force */
  async push(repoPath: string): Promise<void> {
    const branch = (await this.run(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], QUICK_TIMEOUT)).trim()
    if (!branch || branch === 'HEAD') throw new AppError('GIT_FAILED', '当前不在分支上，无法 push')
    let upstream = ''
    try {
      upstream = (await this.run(repoPath, ['rev-parse', '--abbrev-ref', '@{upstream}'], QUICK_TIMEOUT)).trim()
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'GIT_FAILED' || !/no upstream|no tracking/i.test(error.detail ?? error.message)) throw error
    }
    if (upstream) {
      await this.run(repoPath, ['push'], NETWORK_TIMEOUT)
      return
    }
    assertBranchName(branch)
    const remote = await this.pushRemote(repoPath)
    await this.run(repoPath, ['push', '--set-upstream', remote, branch], NETWORK_TIMEOUT)
  }

  async branches(repoPath: string): Promise<BranchList> {
    const [out, refs] = await Promise.all([
      this.run(repoPath, ['branch', '--format=%(HEAD)%00%(refname:short)'], QUICK_TIMEOUT),
      this.historyRefs(repoPath)
    ])
    return { ...parseBranchList(out), remote: refs.remote }
  }

  /** 有未提交的已跟踪改动时拒绝切换：git switch 会把改动静默带到目标分支 */
  async checkout(repoPath: string, branch: string): Promise<void> {
    assertBranchName(branch)
    await this.assertClean(repoPath)
    const name = branch.trim()
    if (await this.refExists(repoPath, `refs/remotes/${name}`)) {
      const slash = name.indexOf('/')
      const localName = slash >= 0 ? name.slice(slash + 1) : name
      if (localName && (await this.refExists(repoPath, `refs/heads/${localName}`))) {
        await this.run(repoPath, ['switch', localName], SWITCH_TIMEOUT)
      } else {
        await this.run(repoPath, ['switch', '--track', name], SWITCH_TIMEOUT)
      }
      return
    }
    await this.run(repoPath, ['switch', name], SWITCH_TIMEOUT)
  }

  async createBranch(repoPath: string, branch: string, startPoint: string): Promise<void> {
    assertBranchName(branch)
    assertBranchName(startPoint)
    await this.run(repoPath, ['switch', '-c', branch.trim(), startPoint.trim()], SWITCH_TIMEOUT)
  }

  /** 把 source 合并进本地分支 target。不在 target 上时先切换。冲突则取消这次合并。 */
  async merge(repoPath: string, source: string, target: string): Promise<void> {
    assertBranchName(source)
    assertBranchName(target)
    const from = source.trim()
    const into = target.trim()
    if (from === into) throw new AppError('INVALID_BRANCH', '不能把一个分支合并到它自己')
    if (!(await this.refExists(repoPath, `refs/heads/${into}`))) {
      throw new AppError('INVALID_BRANCH', `目标分支不在本地：${into}`)
    }
    const sourceExists =
      (await this.refExists(repoPath, `refs/heads/${from}`)) || (await this.refExists(repoPath, `refs/remotes/${from}`))
    if (!sourceExists) throw new AppError('INVALID_BRANCH', `找不到要合并的分支：${from}`)

    const current = (await this.run(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], QUICK_TIMEOUT)).trim()
    if (current !== into) await this.checkout(repoPath, into)
    else await this.assertClean(repoPath, '合并')

    try {
      await this.run(repoPath, ['merge', '--no-edit', from], SWITCH_TIMEOUT)
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'GIT_FAILED') throw error
      const merging = await this.refExists(repoPath, 'MERGE_HEAD')
      if (merging) await this.run(repoPath, ['merge', '--abort'], QUICK_TIMEOUT).catch(() => undefined)
      const cancelled = merging ? '，已取消这次合并' : ''
      throw new AppError('GIT_FAILED', `合并 ${from} 到 ${into} 没有完成${cancelled}：${error.message}`, error.detail ?? error.message)
    }
  }

  /** 工作区改动（含未跟踪文件，逐个列出），路径为仓库内 / 分隔的相对路径 */
  async changes(repoPath: string): Promise<WorktreeChange[]> {
    const out = await this.run(repoPath, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '-uall'], QUICK_TIMEOUT)
    return parsePorcelainZ(out)
  }

  async diff(repoPath: string, path: string): Promise<string> {
    const change = await this.requireChanged(repoPath, [path])
    const root = await this.toplevel(repoPath)
    if (change[0].code === '??') {
      const buf = await readFile(join(root, path))
      if (buf.includes(0)) return `新文件 ${path}（二进制）`
      const text = buf.subarray(0, DIFF_MAX_BYTES).toString('utf8').replace(/\r\n/g, '\n').replace(/\n$/, '')
      return `新文件 ${path}\n${text.split('\n').map((l) => `+${l}`).join('\n')}`
    }
    let out = await this.run(root, ['-c', 'core.quotepath=off', 'diff', 'HEAD', '--', path], QUICK_TIMEOUT).catch(
      () => this.run(root, ['-c', 'core.quotepath=off', 'diff', '--cached', '--', path], QUICK_TIMEOUT)
    )
    if (!out.trim()) {
      out = await this.run(root, ['-c', 'core.quotepath=off', 'diff', '--', path], QUICK_TIMEOUT).catch(() => '')
    }
    return out.length > DIFF_MAX_BYTES ? `${out.slice(0, DIFF_MAX_BYTES)}\n…（diff 过长，已截断）` : out
  }

  /** 汇总选中文件的 diff 片段、分支名与最近提交标题，供 AI 生成 commit message（参考 Orca：minimal diff + 过滤锁文件/产物 + 大 diff 退回文件摘要） */
  async commitMaterial(
    repoPath: string,
    files: string[],
    maxTotalChars = 8_000
  ): Promise<{ files: WorktreeChange[]; diff: string; recentSubjects: string[]; branch: string | null }> {
    if (!files.length) throw new AppError('INVALID_COMMIT', '请先勾选要提交的文件')
    const [matched, root] = await Promise.all([this.requireChanged(repoPath, files), this.toplevel(repoPath)])
    const noisy = (p: string) =>
      /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb|dist\/|build\/)|(?:\.map|\.min\.js|\.min\.css|\.snap|\.tsbuildinfo)$/i.test(
        p.replace(/\\/g, '/')
      )
    const tracked = matched.filter((f) => f.code !== '??' && !noisy(f.path)).map((f) => f.path)
    const untracked = matched.filter((f) => f.code === '??' && !noisy(f.path)).map((f) => f.path)

    const [branchOut, recentOut, trackedDiff] = await Promise.all([
      this.run(root, ['rev-parse', '--abbrev-ref', 'HEAD'], QUICK_TIMEOUT).catch(() => ''),
      this.run(root, ['log', '-5', '--format=%s'], QUICK_TIMEOUT).catch(() => ''),
      tracked.length > 0
        ? this.run(
            root,
            ['-c', 'core.quotepath=off', 'diff', 'HEAD', '--patch', '--minimal', '--no-color', '--no-ext-diff', '--unified=1', '--', ...tracked],
            QUICK_TIMEOUT
          ).catch(() =>
            this.run(
              root,
              ['-c', 'core.quotepath=off', 'diff', '--cached', '--patch', '--minimal', '--no-color', '--no-ext-diff', '--unified=1', '--', ...tracked],
              QUICK_TIMEOUT
            ).catch(() => '')
          )
        : Promise.resolve('')
    ])

    const recentSubjects = recentOut
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)

    const chunks: string[] = []
    if (trackedDiff.trim()) {
      chunks.push(
        trackedDiff.length > maxTotalChars
          ? `${trackedDiff.slice(0, maxTotalChars)}\n…（diff 已截断）`
          : trackedDiff.trim()
      )
    }

    // 未跟踪的新文件只读取前 3 个文件的头部摘要，避免读取大量文件拖慢速度
    for (const p of untracked.slice(0, 3)) {
      if (chunks.join('\n').length >= maxTotalChars) break
      const buf = await readFile(join(root, p)).catch(() => null)
      if (!buf || buf.includes(0)) continue
      const excerpt = buf.subarray(0, 500).toString('utf8').replace(/\r\n/g, '\n').trim()
      if (excerpt) chunks.push(`新文件 ${p}:\n${excerpt}`)
    }

    const branchRaw = branchOut.trim()
    return {
      files: matched,
      diff: chunks.join('\n\n'),
      recentSubjects,
      branch: branchRaw && branchRaw !== 'HEAD' ? branchRaw : null
    }
  }

  /** 只提交选中的文件：commit 带路径时不会带上其他已暂存的改动 */
  async commitFiles(repoPath: string, files: string[], message: string): Promise<string> {
    if (!files.length) throw new AppError('INVALID_COMMIT', '没有选择要提交的文件')
    if (!message.trim()) throw new AppError('INVALID_COMMIT', '提交信息不能为空')
    await this.requireChanged(repoPath, files)
    const root = await this.toplevel(repoPath)
    await this.run(root, ['add', '-A', '--', ...files], QUICK_TIMEOUT)
    await this.run(root, ['commit', '-m', message.trim(), '--', ...files], COMMIT_TIMEOUT)
    return (await this.run(root, ['rev-parse', '--short', 'HEAD'], QUICK_TIMEOUT)).trim()
  }

  /** 撤销选中文件的本地改动（已跟踪文件恢复到 HEAD，未跟踪或新暂存文件直接删除） */
  async discardFiles(repoPath: string, files: string[]): Promise<void> {
    if (!files.length) throw new AppError('INVALID_DISCARD', '没有选择要撤销的文件')
    const matched = await this.requireChanged(repoPath, files)
    const root = resolve(await this.toplevel(repoPath))

    const untracked: string[] = []
    const added: string[] = []
    const tracked: string[] = []

    for (const item of matched) {
      const full = resolve(root, item.path)
      if (!full.startsWith(root + sep)) {
        throw new AppError('INVALID_PATH', `非法的仓库内路径：${item.path}`)
      }
      if (item.code === '??') untracked.push(full)
      else if (item.code.startsWith('A')) added.push(item.path)
      else tracked.push(item.path)
    }

    if (tracked.length > 0) {
      await this.run(root, ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...tracked], QUICK_TIMEOUT).catch(
        async () => {
          await this.run(root, ['reset', 'HEAD', '--', ...tracked], QUICK_TIMEOUT).catch(() => undefined)
          await this.run(root, ['checkout', '--', ...tracked], QUICK_TIMEOUT)
        }
      )
    }
    if (added.length > 0) {
      await this.run(root, ['rm', '-f', '--', ...added], QUICK_TIMEOUT)
    }
    for (const full of untracked) {
      await rm(full, { force: true })
    }
  }

  async stashes(repoPath: string): Promise<GitStashEntry[]> {
    const out = await this.run(repoPath, ['stash', 'list', '--format=%gd%x00%cr%x00%gs'], QUICK_TIMEOUT)
    return parseStashList(out)
  }

  /** 贮藏全部本地改动（默认包含未跟踪文件 -u） */
  async stashPush(repoPath: string, message?: string): Promise<void> {
    const changes = await this.changes(repoPath)
    if (changes.length === 0) throw new AppError('STASH_EMPTY', '当前工作区没有可贮藏的改动')
    const args = ['stash', 'push', '-u']
    if (message?.trim()) args.push('-m', message.trim())
    await this.run(repoPath, args, SWITCH_TIMEOUT)
  }

  async stashPop(repoPath: string, index = 0): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new AppError('INVALID_STASH', '无效的贮藏编号')
    await this.run(repoPath, ['stash', 'pop', `stash@{${index}}`], SWITCH_TIMEOUT)
  }

  async stashDrop(repoPath: string, index: number): Promise<void> {
    if (!Number.isInteger(index) || index < 0) throw new AppError('INVALID_STASH', '无效的贮藏编号')
    await this.run(repoPath, ['stash', 'drop', `stash@{${index}}`], QUICK_TIMEOUT)
  }

  async toplevel(repoPath: string): Promise<string> {
    return (await this.run(repoPath, ['rev-parse', '--show-toplevel'], QUICK_TIMEOUT)).trim()
  }

  async commonDir(repoPath: string): Promise<string> {
    return (await this.run(repoPath, ['rev-parse', '--path-format=absolute', '--git-common-dir'], QUICK_TIMEOUT)).trim()
  }

  /** 查看某条引用的提交，不切换工作区。子目录下只包含碰到该目录的提交。 */
  async history(repoPath: string, opts: HistoryQuery): Promise<HistoryPage> {
    const limit = Math.min(HISTORY_PAGE, Math.max(1, Math.floor(opts.limit ?? HISTORY_PAGE)))
    const skip = Math.max(0, Math.floor(opts.skip ?? 0))
    const path = assertPath(opts.path)
    const args = ['-c', 'core.quotepath=off', 'log']
    if (opts.all) {
      args.push('--all', '--topo-order')
    } else {
      args.push(assertRev(opts.ref))
    }
    args.push(
      '-n',
      String(limit + 1),
      `--skip=${skip}`,
      '--format=%x1e%H%x1f%h%x1f%aI%x1f%an%x1f%P%x1f%D%x1f%s'
    )
    const author = opts.author?.trim()
    if (author) args.push(`--author=${escapeAuthor(author)}`)
    args.push('--', path ?? '.')
    const out = await this.run(repoPath, args, QUICK_TIMEOUT).catch((e) => {
      if (e instanceof AppError && e.code === 'GIT_FAILED' && /does not have any commits/.test(e.detail ?? '')) return ''
      throw e
    })
    const commits = parseHistory(out)
    return { commits: commits.slice(0, limit), hasMore: commits.length > limit }
  }

  async historyRefs(repoPath: string): Promise<HistoryRefs> {
    const out = await this.run(
      repoPath,
      ['for-each-ref', '--format=%(refname)%00%(refname:short)', 'refs/heads', 'refs/remotes'],
      QUICK_TIMEOUT
    )
    const local: string[] = []
    const remote: string[] = []
    for (const line of out.split(/\r?\n/)) {
      if (!line) continue
      const [full = '', short = ''] = line.split('\0')
      if (!short || short === 'HEAD' || short.endsWith('/HEAD')) continue
      if (full.startsWith('refs/heads/')) local.push(short)
      else if (full.startsWith('refs/remotes/')) remote.push(short)
    }
    return { local, remote }
  }

  /** 某次提交碰到的文件。在子目录下执行时路径相对该目录。 */
  async listCommitFiles(repoPath: string, rev: string): Promise<CommitFileChange[]> {
    const hash = assertRev(rev)
    const prefix = (await this.run(repoPath, ['rev-parse', '--show-prefix'], QUICK_TIMEOUT)).trim().replace(/\\/g, '/')
    const out = await this.run(
      repoPath,
      ['-c', 'core.quotepath=off', 'show', '-z', '--first-parent', '--name-status', '--format=', hash, '--', '.'],
      QUICK_TIMEOUT
    )
    return parseNameStatus(out)
      .map((file) => ({
        status: file.status,
        path: stripPrefix(file.path, prefix),
        oldPath: file.oldPath ? stripPrefix(file.oldPath, prefix) : undefined
      }))
      .filter((file) => file.path)
  }

  /** 某次提交里单个文件的 unified diff，供左右对照。 */
  async showFileDiff(repoPath: string, rev: string, file: string): Promise<string> {
    const hash = assertRev(rev)
    const path = assertPath(file)
    if (!path) throw new AppError('INVALID_PATH', '没有要查看的文件')
    const out = await this.run(
      repoPath,
      ['-c', 'core.quotepath=off', 'show', '--format=', '--unified=3', hash, '--', path],
      QUICK_TIMEOUT
    )
    return out.length > DIFF_MAX_BYTES ? `${out.slice(0, DIFF_MAX_BYTES)}\n…（diff 过长，已截断）` : out
  }

  /**
   * 所有引用上指定作者的提交（不含合并），日期为包含首尾的本地日期；
   * 在子目录下执行时只统计该目录内的改动
   */
  async log(repoPath: string, opts: { since: string; until: string; authors: string[] }): Promise<GitCommit[]> {
    if (!opts.authors.length) return []
    const out = await this.run(
      repoPath,
      [
        '-c',
        'core.quotepath=off',
        'log',
        '--all',
        '--no-merges',
        '--fixed-strings',
        `--since=${opts.since} 00:00:00`,
        `--until=${opts.until} 23:59:59`,
        ...opts.authors.map((a) => `--author=${a}`),
        '--format=%x1e%H%x1f%aI%x1f%s',
        '--shortstat',
        '--',
        '.'
      ],
      NETWORK_TIMEOUT
    ).catch((e) => {
      if (e instanceof AppError && e.code === 'GIT_FAILED' && /does not have any commits/.test(e.detail ?? '')) return ''
      throw e
    })
    return parseLog(out)
  }

  /** 读取某个提交上的文件。rev 不存在或该提交没有这个文件时用 missing 区分 */
  async showFile(repoPath: string, rev: string, file: string): Promise<{ text: string } | { missing: 'rev' | 'file' }> {
    if (!rev.trim() || rev.trim().startsWith('-') || rev.includes('..') || !file || file.startsWith('-')) {
      throw new AppError('INVALID_BRANCH', `不能读取这个版本上的文件：「${rev}」`)
    }
    try {
      await this.run(repoPath, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], QUICK_TIMEOUT)
    } catch (error) {
      if (error instanceof AppError && error.code === 'GIT_FAILED') return { missing: 'rev' }
      throw error
    }
    try {
      return { text: await this.run(repoPath, ['show', `${rev}:${file}`], QUICK_TIMEOUT) }
    } catch (error) {
      if (error instanceof AppError && error.code === 'GIT_FAILED') return { missing: 'file' }
      throw error
    }
  }

  async origin(repoPath: string): Promise<string | null> {
    try {
      const out = await this.run(repoPath, ['remote', 'get-url', 'origin'], QUICK_TIMEOUT)
      return out.trim() || null
    } catch {
      return null
    }
  }

  private async assertClean(repoPath: string, action = '切换分支'): Promise<void> {
    const dirty = await this.run(repoPath, ['status', '--porcelain', '--untracked-files=no'], QUICK_TIMEOUT)
    if (!dirty.trim()) return
    const files = dirty.trim().split(/\r?\n/)
    throw new AppError('DIRTY_WORKTREE', `有 ${files.length} 个未提交的改动，请先提交或贮藏后再${action}`, dirty.trim())
  }

  private async refExists(repoPath: string, ref: string): Promise<boolean> {
    try {
      await this.run(repoPath, ['rev-parse', '--verify', '--quiet', ref], QUICK_TIMEOUT)
      return true
    } catch (error) {
      if (error instanceof AppError && error.code === 'GIT_FAILED') return false
      throw error
    }
  }

  private async requireChanged(repoPath: string, files: string[]): Promise<WorktreeChange[]> {
    const changes = await this.changes(repoPath)
    const byPath = new Map(changes.map((c) => [c.path, c]))
    const missing = files.filter((f) => !byPath.has(f))
    if (missing.length) throw new AppError('INVALID_PATH', `不在改动列表中：${missing.join('、')}`)
    return files.map((f) => byPath.get(f) as WorktreeChange)
  }

  private async pushRemote(repoPath: string): Promise<string> {
    const remotes = (await this.run(repoPath, ['remote'], QUICK_TIMEOUT))
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean)
    if (remotes.includes('origin')) return 'origin'
    if (remotes.length === 1) return remotes[0]
    throw new AppError('GIT_FAILED', '这个分支没有上游，仓库里也没有 origin，无法推送')
  }

  private async run(repoPath: string, args: string[], timeoutMs: number): Promise<string> {
    const r = await execCommand(this.gitBin, args, {
      cwd: repoPath,
      timeoutMs,
      env: { ...process.env, ...GIT_ENV }
    })
    const verb = args.find((a) => !a.startsWith('-')) ?? args[0]
    if (r.timedOut) {
      throw new AppError('GIT_TIMEOUT', `git ${verb} 超时（${timeoutMs / 1000} 秒）`, r.stderr)
    }
    if (r.code !== 0) {
      const detail = (r.stderr || r.stdout).trim()
      const summary = detail.split(/\r?\n/).find((l) => l.trim()) ?? `git ${verb} 失败`
      throw new AppError('GIT_FAILED', summary, detail)
    }
    return r.stdout
  }
}
