import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { dirsMatch } from '../../../shared/aiTerminal'
import type { Project, ProjectWorktreeRow } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, refreshWorktreeView, selectWorktree, usePrefs, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { NewTarget, newWorktreeSelection, type TerminalTargetDraft } from './TerminalTargetFields'

const COMMON_SHARED_PATHS = ['node_modules', '.env', '.env.local', '.npmrc']

function cleanSharedInput(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
}

function WorktreeRow({ tree, active, busy, onOpen, onSelect, onRemove }: {
  tree: ProjectWorktreeRow
  active: boolean
  busy: boolean
  onOpen(): void
  onSelect(): void
  onRemove(): void
}) {
  const canClickRemove = !tree.main && (!tree.removalBlock || Boolean(tree.forceRemovable))
  const syncText = (tree.ahead || tree.behind)
    ? `↑${tree.ahead ?? 0} ↓${tree.behind ?? 0}`
    : null
  return (
    <div className="card">
      <strong>{tree.branch ?? '分离 HEAD'}</strong>
      <div className="hint" style={{ overflowWrap: 'anywhere' }}>{tree.path}</div>
      <div className="hint">
        {[
          tree.main && '主工作树',
          active && '当前视图',
          tree.prunable ? 'git 记录已失效' :
            !tree.available ? '目录不存在（失效）' :
              tree.changes === null ? '状态未知' : tree.changes ? `${tree.changes} 处未提交改动` : '无未提交改动',
          syncText
        ].filter(Boolean).join(' · ')}
      </div>
      <div className="button-row wrap">
        <button type="button" className="btn btn-small" disabled={busy || !tree.available} onClick={onOpen}>打开目录</button>
        <button type="button" className="btn btn-small" disabled={busy || active || !tree.available} onClick={onSelect}>切换 Git 视图</button>
        {!tree.main && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy || !canClickRemove}
            title={tree.removalBlock}
            onClick={onRemove}
          >
            {tree.forceRemovable ? '强制移除…' : '移除'}
          </button>
        )}
      </div>
      {!tree.main && tree.removalBlock && <small className="hint">{tree.removalBlock}</small>}
    </div>
  )
}

export function ProjectWorktreeManager({ project }: { project: Project }) {
  const qc = useQueryClient()
  const prefs = usePrefs()
  const savePrefs = useSavePrefs()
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
  const [forceRemove, setForceRemove] = useState(false)
  const [deleteBranch, setDeleteBranch] = useState(false)
  const [draft, setDraft] = useState<TerminalTargetDraft>({})
  const [directory, setDirectory] = useState<string>()
  const [sharedInput, setSharedInput] = useState('')
  const sharedPaths = prefs.data?.repos[project.id]?.worktreeSharedPaths ?? []
  const hasMissing = Boolean(overview.data?.trees.some((tree) => !tree.available))
  const active = overview.data?.trees.find((tree) => tree.available && dirsMatch(tree.path, prefs.data?.repos[project.id]?.worktreePath ?? ''))?.path ?? project.repoPath
  const plan = overview.data ? { ...overview.data.creation, cwd: directory ?? overview.data.creation.cwd } : undefined
  const branch = draft.branch ?? ''
  const baseRef = draft.baseRef ?? plan?.suggestedBase ?? ''
  const creation = newWorktreeSelection(plan, branch, baseRef, draft.checkoutExisting)

  const updateSharedPaths = (next: string[]) => {
    savePrefs.mutate({ repos: { [project.id]: { worktreeSharedPaths: next } } })
  }

  const addSharedPath = (raw: string) => {
    const cleaned = cleanSharedInput(raw)
    if (!cleaned || cleaned.startsWith('..') || /^[a-zA-Z]:/.test(cleaned) || cleaned.startsWith('/') || cleaned.toLowerCase().startsWith('.git')) {
      toast.failure('请输入仓库内的相对路径（不能包含 .. 或 .git）')
      return
    }
    if (sharedPaths.includes(cleaned)) return
    updateSharedPaths([...sharedPaths, cleaned])
    setSharedInput('')
  }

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
        <button
          type="button"
          className={`btn${hasMissing ? ' btn-primary' : ' btn-ghost'}`}
          disabled={busy}
          title="清理目录已被外部删除的失效 worktree 记录（git worktree prune）"
          onClick={() => void action('清理失效工作树失败', async () => {
            const out = await unwrap(api.git.pruneWorktrees(project.id))
            await refresh()
            toast.success('已执行 worktree prune', out || '没有失效记录需要清理')
          })}
        >
          {hasMissing ? '清理失效记录！' : '清理失效记录'}
        </button>
        <button type="button" className="btn" disabled={busy || overview.isFetching} onClick={() => void overview.refetch()}>刷新</button>
      </div>
      <div className="card shared-paths-card">
        <strong>共享路径（新建 worktree 自动同步）</strong>
        <p className="hint">目录自动建 junction/软链（免管理员权限），文件自动拷贝；移除工作树前若目录含已忽略的共享项需先手动清理。</p>
        <div className="shared-paths-chips">
          {sharedPaths.length === 0 ? (
            <span className="hint">尚未配置共享路径</span>
          ) : (
            sharedPaths.map((p) => (
              <span key={p} className="shared-path-chip mono">
                {p}
                <button
                  type="button"
                  aria-label={`移除共享路径 ${p}`}
                  disabled={savePrefs.isPending}
                  onClick={() => updateSharedPaths(sharedPaths.filter((item) => item !== p))}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <div className="button-row wrap">
          {COMMON_SHARED_PATHS.filter((p) => !sharedPaths.includes(p)).map((p) => (
            <button
              key={p}
              type="button"
              className="btn btn-small btn-ghost"
              disabled={savePrefs.isPending}
              onClick={() => addSharedPath(p)}
            >
              + {p}
            </button>
          ))}
        </div>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            addSharedPath(sharedInput)
          }}
        >
          <input
            className="mono"
            placeholder="相对路径，如 apps/web/node_modules"
            value={sharedInput}
            disabled={savePrefs.isPending}
            onChange={(e) => setSharedInput(e.target.value)}
          />
          <button className="btn btn-small" type="submit" disabled={savePrefs.isPending || !sharedInput.trim()}>
            添加
          </button>
        </form>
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
              const shared = await unwrap(api.git.createWorktree(project.id, { cwd, branch, baseRef, checkoutExisting }))
              setCreating(false)
              setDirectory(undefined)
              setDraft({})
              await refresh()
              const detail = [
                cwd,
                shared.linked.length ? `已共享：${shared.linked.join('、')}` : '',
                shared.skipped.length ? `已跳过：${shared.skipped.map((s) => `${s.path}（${s.reason}）`).join('、')}` : ''
              ].filter(Boolean).join('\n')
              toast.success('已创建工作树', detail)
            })
          }}>创建</button>
        </div>
      )}
      {confirming && (
        <div className="card">
          <p>移除工作树？本地目录将被移除{deleteBranch && confirming.branch ? `，并删除分支「${confirming.branch}」` : '，分支会保留'}。</p>
          <p className="hint" style={{ overflowWrap: 'anywhere' }}>{confirming.path}</p>
          {confirming.removalBlock && <p className="error-text">{confirming.removalBlock}</p>}
          <div className="wt-confirm-opts">
            {confirming.forceRemovable && (
              <label className="wt-confirm-check">
                <input
                  type="checkbox"
                  checked={forceRemove}
                  disabled={busy}
                  onChange={(e) => setForceRemove(e.target.checked)}
                />
                <span>强制移除（丢弃未提交改动 / 分离 HEAD）</span>
              </label>
            )}
            {confirming.branch && (
              <label className="wt-confirm-check">
                <input
                  type="checkbox"
                  checked={deleteBranch}
                  disabled={busy}
                  onChange={(e) => setDeleteBranch(e.target.checked)}
                />
                <span>同时删除本地分支 <code className="mono">{confirming.branch}</code>{forceRemove ? '（-D 强制）' : '（-d 仅已合并）'}</span>
              </label>
            )}
          </div>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || (Boolean(confirming.forceRemovable) && !forceRemove)}
              onClick={() => void action('移除工作树失败', async () => {
                const res = await unwrap(api.git.removeWorktree(project.id, confirming.path, {
                  force: forceRemove,
                  deleteBranch: deleteBranch && Boolean(confirming.branch)
                }))
                setConfirming(null)
                setForceRemove(false)
                setDeleteBranch(false)
                await refresh()
                const detail = [
                  res.unlinked.length ? `已自动解链共享项：${res.unlinked.join('、')}` : '',
                  res.deletedBranch ? `已删除分支：${res.deletedBranch}` : ''
                ].filter(Boolean).join(' · ')
                if (res.warning) toast.failure(res.warning)
                else toast.success('工作树已移除', detail || (deleteBranch ? undefined : '分支已保留'))
              })}
            >
              {forceRemove ? '确认强制移除' : '确认移除'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setConfirming(null); setForceRemove(false); setDeleteBranch(false) }}>取消</button>
          </div>
        </div>
      )}
      {overview.data?.trees.map((tree) => (
        <WorktreeRow key={tree.path} tree={tree} active={dirsMatch(tree.path, active)} busy={busy}
          onOpen={() => void action('打开目录失败', async () => { await unwrap(api.git.openWorktree(project.id, tree.path)) })}
          onSelect={() => void action('切换工作树失败', () => selectWorktree(qc, project.id, dirsMatch(tree.path, project.repoPath) ? null : tree.path))}
          onRemove={() => { setCreating(false); setConfirming(tree); setForceRemove(Boolean(tree.forceRemovable)); setDeleteBranch(false) }} />
      ))}
    </div>
  )
}
