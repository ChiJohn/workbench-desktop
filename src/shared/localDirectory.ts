export type LocalDirectoryMode = 'in_place' | 'worktree'

/** 没选过时直接在仓库目录里跑。worktree 要在设置里显式打开。 */
export function localDirectoryMode(value: string | undefined): LocalDirectoryMode {
  return value === 'worktree' ? 'worktree' : 'in_place'
}
