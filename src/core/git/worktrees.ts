import { dirsMatch } from '../../shared/aiTerminal'
import type { GitWorktree } from '../../shared/types'

export type { GitWorktree }

/** 解析 `git worktree list --porcelain`。主目录和链接的工作树都在里面。 */
export function parseWorktreeList(porcelain: string): GitWorktree[] {
  const trees: GitWorktree[] = []
  let current: GitWorktree | null = null
  const flush = () => {
    if (current) trees.push(current)
    current = null
  }
  for (const line of porcelain.split(/\r?\n/)) {
    if (!line.trim()) {
      flush()
      continue
    }
    if (line.startsWith('worktree ')) {
      flush()
      current = { path: line.slice('worktree '.length), branch: null, detached: false, bare: false }
      continue
    }
    if (!current) continue
    if (line.startsWith('branch ')) current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
    else if (line === 'detached') current.detached = true
    else if (line === 'bare') current.bare = true
    else if (line === 'prunable' || line.startsWith('prunable ')) current.prunable = true
  }
  flush()
  return trees.filter((tree) => !tree.bare)
}

/** 选中的目录必须是这个仓库的工作树，否则回到登记的仓库路径。 */
export function pickWorktree(repoPath: string, selected: string | null | undefined, trees: GitWorktree[]): string {
  if (!selected) return repoPath
  return trees.find((tree) => dirsMatch(tree.path, selected))?.path ?? repoPath
}

/** 保存的目录不在列表里，或 git 读失败时，用登记的仓库路径。 */
export async function resolveRepoPath(
  git: { worktrees(repoPath: string): Promise<GitWorktree[]> },
  repoPath: string,
  selected?: string | null
): Promise<string> {
  if (!selected) return repoPath
  try {
    return pickWorktree(repoPath, selected, await git.worktrees(repoPath))
  } catch {
    return repoPath
  }
}
