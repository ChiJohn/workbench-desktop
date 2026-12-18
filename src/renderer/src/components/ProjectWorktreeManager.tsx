import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { dirsMatch } from '../../../shared/aiTerminal'
import type { Project, ProjectWorktreeRow } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, refreshWorktreeView, selectWorktree, usePrefs } from '../queries'
import { toast } from '../stores/toast'
import { NewTarget, newWorktreeSelection, type TerminalTargetDraft } from './TerminalTargetFields'

function WorktreeRow({ tree, active, busy, onOpen, onSelect, onRemove }: {
  tree: ProjectWorktreeRow
  active: boolean
  busy: boolean
  onOpen(): void
  onSelect(): void
  onRemove(): void
}) {
  return (
    <div className="card">
      <strong>{tree.branch ?? '分离 HEAD'}</strong>
      <div className="hint" style={{ overflowWrap: 'anywhere' }}>{tree.path}</div>
      <div className="hint">
        {[tree.main && '主工作树', active && '当前视图', !tree.available ? '目录不存在' :
          tree.changes === null ? '状态未知' : tree.changes ? `${tree.changes} 处未提交改动` : '无未提交改动'].filter(Boolean).join(' · ')}
      </div>
      <div className="button-row wrap">
        <button type="button" className="btn btn-small" disabled={busy || !tree.available} onClick={onOpen}>打开目录</button>
        <button type="button" className="btn btn-small" disabled={busy || active || !tree.available} onClick={onSelect}>切换 Git 视图</button>
        {!tree.main && <button type="button" className="btn btn-small" disabled={busy || Boolean(tree.removalBlock)} title={tree.removalBlock} onClick={onRemove}>移除</button>}
      </div>
      {!tree.main && tree.removalBlock && <small className="hint">{tree.removalBlock}</small>}
    </div>
  )
}

export function ProjectWorktreeManager({ project }: { project: Project }) {
  const qc = useQueryClient()
  const prefs = usePrefs()
  const overviewKey = ['projectWorktreeOverview', project.id] as const
  const overview = useQuery({
    queryKey: overviewKey,
    queryFn: () => unwrap(api.git.worktreeOverview(project.id)),
    enabled: project.available,
    retry: false
  })
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<ProjectWorktreeRow | null>(null)
  const [draft, setDraft] = useState<TerminalTargetDraft>({})
  const [directory, setDirectory] = useState<string>()
  const active = overview.data?.trees.find((tree) => tree.available && dirsMatch(tree.path, prefs.data?.repos[project.id]?.worktreePath ?? ''))?.path ?? project.repoPath
  const plan = overview.data ? { ...overview.data.creation, cwd: directory ?? overview.data.creation.cwd } : undefined
  const branch = draft.branch ?? ''
  const baseRef = draft.baseRef ?? plan?.suggestedBase ?? ''
  const creation = newWorktreeSelection(plan, branch, baseRef, draft.checkoutExisting)

  const action = async (label: string, run: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await run()
    } catch (error) {
      toast.error(error, label)
    } finally {
      setBusy(false)
    }
  }
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: overviewKey }),
      qc.invalidateQueries({ queryKey: qk.worktrees(project.id) }),
      qc.invalidateQueries({ queryKey: qk.prefs }),
      refreshWorktreeView(qc, project.id)
    ])
  }

  if (!project.available) return <p className="hint">项目仓库不可用：{project.unavailableReason}</p>

  return (
    <div className="form">
      <div className="button-row">
        <button type="button" className="btn btn-primary" disabled={busy || !plan?.baseRefs.length}
          onClick={() => { setCreating(!creating); setConfirming(null) }}>
          {creating ? '收起新建' : '新建工作树'}
        </button>
        <button type="button" className="btn" disabled={busy || overview.isFetching} onClick={() => void overview.refetch()}>刷新</button>
      </div>
      {overview.isPending && <p className="hint">读取工作树…</p>}
      {overview.isError && <p className="error-text">{overview.error.message}</p>}
      {creating && plan && (
        <div className="form">
          <label>
            <span>新工作树目录（输入尚不存在的完整路径）</span>
            <input className="mono" disabled={busy} value={plan.cwd} onChange={(e) => setDirectory(e.target.value)} />
          </label>
          <NewTarget plan={plan} branch={branch} baseRef={baseRef} checkoutExisting={draft.checkoutExisting} busy={busy}
            onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))} />
          <button type="button" className="btn btn-primary" disabled={busy || !creation?.cwd.trim()} onClick={() => {
            if (!creation) return
            void action('新建工作树失败', async () => {
              const { cwd, branch, baseRef, checkoutExisting } = creation
              await unwrap(api.git.createWorktree(project.id, { cwd, branch, baseRef, checkoutExisting }))
              setCreating(false)
              setDirectory(undefined)
              setDraft({})
              await refresh()
              toast.success('已创建工作树', cwd)
            })
          }}>创建</button>
        </div>
      )}
      {confirming && (
        <div className="card">
          <p>移除工作树？本地目录将被移除，分支会保留。</p>
          <p className="hint" style={{ overflowWrap: 'anywhere' }}>{confirming.path}</p>
          <div className="button-row">
            <button type="button" className="btn" disabled={busy} onClick={() => void action('移除工作树失败', async () => {
              await unwrap(api.git.removeWorktree(project.id, confirming.path))
              setConfirming(null)
              await refresh()
              toast.success('工作树已移除，分支已保留')
            })}>确认移除</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirming(null)}>取消</button>
          </div>
        </div>
      )}
      {overview.data?.trees.map((tree) => (
        <WorktreeRow key={tree.path} tree={tree} active={dirsMatch(tree.path, active)} busy={busy}
          onOpen={() => void action('打开目录失败', async () => { await unwrap(api.git.openWorktree(project.id, tree.path)) })}
          onSelect={() => void action('切换工作树失败', () => selectWorktree(qc, project.id, dirsMatch(tree.path, project.repoPath) ? null : tree.path))}
          onRemove={() => { setCreating(false); setConfirming(tree) }} />
      ))}
    </div>
  )
}
