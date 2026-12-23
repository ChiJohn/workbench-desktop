import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { dirsMatch } from '../../shared/aiTerminal'
import type { GitWorktree, ReleaseInfo, RepoPrefs, RepoStatus } from '../../shared/types'
import { readScripts } from '../runner/packageScripts'
import { resolveProjectDir } from './projectDir'
import { defaultDesc, defaultVersion, detectEnvs } from './releaseConfig'

/**
 * 登记路径可能是 monorepo 的子目录（如 repo/apps/groupbuy）。
 * 切换工作树后，git worktree list 返回的是仓库根目录；
 * 这里把子路径拼回当前工作树，保证读取 package.json 与执行构建脚本落在子应用目录。
 */
export function resolveReleaseAppPath(
  registeredPath: string,
  activeWorktreePath: string,
  trees: Pick<GitWorktree, 'path'>[],
  exists: (path: string) => boolean = existsSync
): string {
  if (dirsMatch(registeredPath, activeWorktreePath)) return activeWorktreePath
  const regAbs = resolve(registeredPath)
  const matched = trees
    .map((tree) => {
      const treePath = resolve(tree.path)
      return { treePath, rel: relative(treePath, regAbs) }
    })
    .filter(({ rel }) => rel !== '' && !/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel))
    .sort((a, b) => b.treePath.length - a.treePath.length)[0]
  if (!matched) return activeWorktreePath
  const candidate = resolve(activeWorktreePath, matched.rel)
  return exists(candidate) ? candidate : activeWorktreePath
}

async function readPackageVersion(dir: string): Promise<string | undefined> {
  try {
    const pkg = JSON.parse((await readFile(join(dir, 'package.json'), 'utf8')).replace(/^\uFEFF/, ''))
    return typeof pkg.version === 'string' ? pkg.version : undefined
  } catch {
    return undefined
  }
}

export async function buildReleaseInfo(input: {
  repoPath: string
  root: string
  repoPrefs: RepoPrefs
  status: RepoStatus | null
}): Promise<ReleaseInfo> {
  const { repoPath, root, repoPrefs, status } = input
  const [{ scripts }, projectDir, pkgVersion] = await Promise.all([
    readScripts(repoPath),
    resolveProjectDir(root).catch(() => null),
    readPackageVersion(repoPath)
  ])
  const envs = detectEnvs(scripts, repoPrefs.releaseEnvs)
  return {
    root,
    native: envs.length === 0,
    envs,
    appid: projectDir?.appid ?? null,
    defaultVersion: defaultVersion(repoPrefs.lastUploadVersion, pkgVersion),
    defaultDesc: defaultDesc(status?.branch ?? null, status?.lastCommit ?? null),
    branch: status?.branch ?? null,
    commit: status?.lastCommit ?? null,
    changes: status?.changes ?? 0
  }
}
