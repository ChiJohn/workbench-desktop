import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync } from 'node:fs'
import { dirname, isAbsolute, normalize, relative, resolve, sep } from 'node:path'
import type { WorktreeSharedResult } from '../../shared/types'

/** 过滤并规范化仓库内相对共享路径（去空、去重、禁绝对路径 / 越界 / .git）。 */
export function normalizeSharedPaths(raw?: readonly string[] | null): string[] {
  if (!raw?.length) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    const cleaned = item
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/\/+$/, '')
    if (!cleaned || cleaned === '.' || isAbsolute(cleaned) || /^[a-zA-Z]:/.test(cleaned) || cleaned.includes('\0')) {
      continue
    }
    const parts = normalize(cleaned).split(sep).filter(Boolean)
    if (!parts.length || parts.some((p) => p === '..') || parts[0].toLowerCase() === '.git') continue
    const key = parts.join('/')
    if (seen.has(key)) continue
    seen.add(key)
    result.push(key)
  }
  return result
}

function insideRoot(root: string, target: string): boolean {
  const rel = relative(root, target)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/**
 * 将主仓库里已存在的 gitignored 目录/文件同步到新建 worktree。
 * - 目录：Windows 使用 junction（免管理员权限），其他平台使用 dir symlink。
 * - 文件：直接拷贝，避免 Windows 文件 symlink 权限问题。
 * 失败或已存在时跳过并记录，不中断 worktree 创建。
 */
export function applyWorktreeSharedPaths(
  mainRepoPath: string,
  worktreePath: string,
  paths?: readonly string[] | null
): WorktreeSharedResult {
  const items = normalizeSharedPaths(paths)
  const linked: string[] = []
  const skipped: WorktreeSharedResult['skipped'] = []
  if (!items.length) return { linked, skipped }

  let realMain: string
  let realTree: string
  try {
    realMain = realpathSync(mainRepoPath)
    realTree = realpathSync(worktreePath)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { linked, skipped: items.map((path) => ({ path, reason })) }
  }

  for (const rel of items) {
    const source = resolve(realMain, rel)
    const target = resolve(realTree, rel)
    if (!insideRoot(realMain, source) || !insideRoot(realTree, target)) {
      skipped.push({ path: rel, reason: '路径越界' })
      continue
    }
    if (!existsSync(source)) {
      skipped.push({ path: rel, reason: '主仓库不存在' })
      continue
    }
    if (existsSync(target) || isBrokenLink(target)) {
      skipped.push({ path: rel, reason: '目标已存在' })
      continue
    }
    try {
      const info = lstatSync(source)
      const isDir = info.isDirectory() || (info.isSymbolicLink() && isDirectoryTarget(source))
      mkdirSync(dirname(target), { recursive: true })
      if (isDir) {
        symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir')
      } else {
        copyFileSync(source, target)
      }
      linked.push(rel)
    } catch (error) {
      skipped.push({ path: rel, reason: error instanceof Error ? error.message : String(error) })
    }
  }

  return { linked, skipped }
}

/**
 * 在移除 worktree 前安全解链/清理此前通过 sharedPaths 同步的项：
 * - 符号链接 / junction：直接 unlink（绝不递归进入主仓库源目录），要求目标指向主仓库对应路径或为失效断链。
 * - 普通文件：仅当与主仓库源文件字节完全一致时清理，避免误删用户在子工作树中改过的 .env 文件。
 */
export function cleanWorktreeSharedPaths(
  mainRepoPath: string,
  worktreePath: string,
  paths?: readonly string[] | null
): string[] {
  const items = normalizeSharedPaths(paths)
  const cleaned: string[] = []
  if (!items.length) return cleaned

  let realMain: string
  let realTree: string
  try {
    realMain = realpathSync(mainRepoPath)
    realTree = realpathSync(worktreePath)
  } catch {
    return cleaned
  }

  for (const rel of items) {
    const source = resolve(realMain, rel)
    const target = resolve(realTree, rel)
    if (!insideRoot(realMain, source) || !insideRoot(realTree, target)) continue
    let info
    try {
      info = lstatSync(target)
    } catch {
      continue
    }
    try {
      if (info.isSymbolicLink()) {
        let shouldUnlink = false
        try {
          const targetReal = realpathSync(target)
          const sourceReal = realpathSync(source)
          shouldUnlink = !relative(sourceReal, targetReal)
        } catch {
          // 主仓库源文件已被移走或断链，直接安全解除链接
          shouldUnlink = !existsSync(target)
        }
        if (shouldUnlink) {
          unlinkSync(target)
          cleaned.push(rel)
        }
      } else if (info.isFile() && existsSync(source)) {
        const srcInfo = lstatSync(source)
        if (srcInfo.isFile() && srcInfo.size === info.size) {
          if (readFileSync(source).equals(readFileSync(target))) {
            unlinkSync(target)
            cleaned.push(rel)
          }
        }
      }
    } catch {
      // 单个共享项清理失败不阻断，后续 git status / remove 会给出准确报错
    }
  }
  return cleaned
}

function isBrokenLink(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

function isDirectoryTarget(path: string): boolean {
  try {
    return lstatSync(realpathSync(path)).isDirectory()
  } catch {
    return false
  }
}
