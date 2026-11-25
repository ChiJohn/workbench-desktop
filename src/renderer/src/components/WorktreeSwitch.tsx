import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { dirsMatch } from '../../../shared/aiTerminal'
import { pickWorktree } from '../../../core/git/worktrees'
import type { GitWorktree } from '../../../shared/types'
import { selectWorktree, usePrefs, useWorktrees } from '../queries'
import { toast } from '../stores/toast'

function leaf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.at(-1) ?? path
}

function label(tree: GitWorktree): string {
  return `${leaf(tree.path)} · ${tree.branch ?? '游离头'}`
}

interface Props {
  projectId: string
  repoPath: string
}

export function WorktreeSwitch({ projectId, repoPath }: Props) {
  const trees = useWorktrees(projectId, true)
  const prefs = usePrefs()
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const list = trees.data ?? []
  const active = pickWorktree(repoPath, prefs.data?.repos[projectId]?.worktreePath, list)
  const main = list.find((tree) => dirsMatch(tree.path, repoPath))?.path ?? list[0]?.path

  const choose = async (path: string) => {
    if (dirsMatch(path, active) || busy) return
    setBusy(path)
    try {
      await selectWorktree(qc, projectId, main && dirsMatch(path, main) ? null : path)
    } catch (error) {
      toast.error(error, '切换工作树失败')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="worktree-switch">
      <span className="muted">工作树</span>
      {trees.isPending && <span className="hint">读取中…</span>}
      {trees.isError && <span className="error-text">{trees.error.message}</span>}
      {list.map((tree) => {
        const current = dirsMatch(tree.path, active)
        return (
          <button
            key={tree.path}
            type="button"
            className={current ? 'btn btn-small worktree-current' : 'btn btn-small btn-ghost'}
            aria-current={current ? 'true' : undefined}
            title={tree.path}
            disabled={current || busy !== null}
            onClick={() => void choose(tree.path)}
          >
            {busy === tree.path ? '切换中…' : `${label(tree)}${current ? ' · 当前' : ''}`}
          </button>
        )
      })}
      {trees.isSuccess && list.length < 2 && <span className="hint">只有主目录</span>}
    </div>
  )
}
