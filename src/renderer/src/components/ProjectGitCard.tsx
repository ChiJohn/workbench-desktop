import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { StatusMap } from '../../../shared/ipc'
import type { BranchList, Project } from '../../../shared/types'
import { relativeTime } from '../format'
import { qk, refreshStatus, useBranches, useGitAction, useGitChanges, useGitStashes } from '../queries'
import { BranchSwitcher } from './BranchSwitcher'
import { CollapsibleCard, useCardOpen } from './CollapsibleCard'
import { HistoryPanel } from './HistoryCard'
import { WorktreePanel } from './WorktreeCard'
import { WorktreeSwitch } from './WorktreeSwitch'

interface Props {
  project: Project
  repoStatus?: StatusMap[string]
}

export function ProjectGitCard({ project, repoStatus }: Props) {
  const qc = useQueryClient()
  const open = useCardOpen('git')
  const action = useGitAction()
  const [tab, setTab] = useState<'changes' | 'history'>('changes')
  const [newBranch, setNewBranch] = useState<string | null>(null)
  const [baseBranch, setBaseBranch] = useState('')
  const [merging, setMerging] = useState(false)
  const [mergeFrom, setMergeFrom] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const creating = newBranch !== null
  const branches = useBranches(project.id, open && (creating || merging))
  const changes = useGitChanges(open && tab === 'changes' ? project.id : null)
  const stashes = useGitStashes(project.id, open)

  const visibleCount = changes.data ? changes.data.length : (repoStatus?.ok ? repoStatus.data.changes : 0)
  const stashCount = stashes.data?.length ?? 0

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: qk.gitChanges(project.id) }),
      qc.invalidateQueries({ queryKey: qk.gitStashes(project.id) }),
      qc.invalidateQueries({ queryKey: ['gitDiff', project.id] }),
      qc.invalidateQueries({ queryKey: ['gitHistory', project.id] }),
      qc.invalidateQueries({ queryKey: ['gitHistoryRefs', project.id] }),
      qc.invalidateQueries({ queryKey: qk.worktrees(project.id) }),
      qc.invalidateQueries({ queryKey: qk.branches(project.id) }),
      refreshStatus(qc, project.id)
    ])
  }

  const openCreateBranch = () => {
    setMerging(false)
    setBaseBranch('')
    setNewBranch('')
  }

  const cancelCreateBranch = () => {
    setNewBranch(null)
    setBaseBranch('')
  }

  const openMerge = () => {
    cancelCreateBranch()
    setMergeFrom('')
    setMergeInto(repoStatus?.ok && repoStatus.data.branch ? repoStatus.data.branch : '')
    setMerging(true)
  }

  const cancelMerge = () => {
    setMerging(false)
    setMergeFrom('')
    setMergeInto('')
  }

  const submitBranch = (e: FormEvent) => {
    e.preventDefault()
    if (!newBranch?.trim() || !baseBranch.trim()) return
    action.mutate({
      kind: 'createBranch',
      id: project.id,
      branch: newBranch.trim(),
      startPoint: baseBranch.trim()
    })
    cancelCreateBranch()
  }

  const submitMerge = (e: FormEvent) => {
    e.preventDefault()
    const source = mergeFrom.trim()
    const target = mergeInto.trim()
    if (!source || !target || source === target) return
    if (
      !window.confirm(
        `确认把 ${source} 合并到 ${target}？\n\n项目：${project.name}\n会先切到 ${target}。能快进就快进，否则生成一个合并提交。冲突时会取消这次合并。`
      )
    ) {
      return
    }
    action.mutate({ kind: 'merge', id: project.id, source, target })
    cancelMerge()
  }

  return (
    <CollapsibleCard
      storageKey="git"
      title="Git"
      badges={
        <>
          {!open && repoStatus?.ok && repoStatus.data.branch && (
            <span className="badge mono">{repoStatus.data.branch}</span>
          )}
          {visibleCount > 0 && <span className="task-status st-doing">改动 {visibleCount}</span>}
          {stashCount > 0 && <span className="task-status st-todo">贮藏 {stashCount}</span>}
          {repoStatus?.ok && repoStatus.data.behind > 0 && (
            <span className="task-status st-failed">落后 {repoStatus.data.behind}</span>
          )}
        </>
      }
      actions={
        <button
          className="btn btn-small"
          type="button"
          disabled={changes.isFetching || stashes.isFetching}
          onClick={() => void refreshAll()}
        >
          {changes.isFetching ? '刷新中…' : '刷新'}
        </button>
      }
    >
      <div className="git-overview">
        <div className="status-line">
          {repoStatus?.ok ? (
            <>
              <BranchSwitcher projectId={project.id} projectName={project.name} branch={repoStatus.data.branch} />
              {repoStatus.data.upstream ? (
                <span className="mono" title={repoStatus.data.upstream}>
                  ↑{repoStatus.data.ahead}{' '}
                  <span className={repoStatus.data.behind ? 'error-text' : ''}>↓{repoStatus.data.behind}</span>
                </span>
              ) : (
                <span className="muted">无上游</span>
              )}
              <span className={repoStatus.data.changes ? 'warn-text' : 'muted'}>改动 {repoStatus.data.changes}</span>
            </>
          ) : repoStatus && !repoStatus.ok ? (
            <span className="error-text" title={repoStatus.error.detail}>
              {repoStatus.error.message}
            </span>
          ) : (
            <span className="muted">读取状态…</span>
          )}
        </div>

        <WorktreeSwitch projectId={project.id} repoPath={project.repoPath} />

        {repoStatus?.ok && (
          <div className="last-commit">
            {repoStatus.data.lastCommit ? (
              <>
                <span className="mono muted">{repoStatus.data.lastCommit.hash}</span>{' '}
                {repoStatus.data.lastCommit.subject}
                <span className="muted">（{relativeTime(repoStatus.data.lastCommit.timestamp)}）</span>
              </>
            ) : (
              <span className="muted">暂无提交</span>
            )}
          </div>
        )}

        <div className="button-row">
          <button
            className="btn"
            type="button"
            disabled={action.isPending}
            onClick={() => {
              const branch = repoStatus?.ok ? (repoStatus.data.branch ?? '(detached)') : '当前分支'
              if (window.confirm(`确认 pull？\n\n项目：${project.name}\n分支：${branch}（仅快进合并）`)) {
                action.mutate({ kind: 'pull', id: project.id })
              }
            }}
          >
            pull
          </button>
          <button
            className="btn"
            type="button"
            disabled={action.isPending}
            onClick={() => {
              const branch = repoStatus?.ok ? (repoStatus.data.branch ?? '(detached)') : '当前分支'
              const ahead = repoStatus?.ok ? repoStatus.data.ahead : 0
              if (
                window.confirm(
                  `确认 push？\n\n项目：${project.name}\n分支：${branch}\n领先 ${ahead} 个提交。没有上游时会推到 origin 并记住跟踪，不强制覆盖远程`
                )
              ) {
                action.mutate({ kind: 'push', id: project.id })
              }
            }}
          >
            push
          </button>
          <button
            className="btn"
            type="button"
            disabled={action.isPending}
            onClick={() => action.mutate({ kind: 'fetch', id: project.id })}
          >
            fetch
          </button>
          {!creating && !merging && (
            <>
              <button className="btn" type="button" disabled={action.isPending} onClick={openCreateBranch}>
                新建分支
              </button>
              <button className="btn" type="button" disabled={action.isPending} onClick={openMerge}>
                合并分支
              </button>
            </>
          )}
          {creating && (
            <form className="inline-form" onSubmit={submitBranch}>
              <select
                className="mono"
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && cancelCreateBranch()}
                aria-label="基分支"
              >
                <option value="" disabled>
                  {branches.isLoading ? '加载分支…' : '选择基分支'}
                </option>
                <optgroup label="本地">
                  {(branches.data?.local ?? []).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
                {(branches.data?.remote?.length ?? 0) > 0 && (
                  <optgroup label="远程">
                    {branches.data?.remote.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <input
                autoFocus
                className="mono"
                placeholder="feature/xxx"
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && cancelCreateBranch()}
              />
              <button className="btn btn-primary" type="submit" disabled={!baseBranch.trim() || !newBranch.trim()}>
                创建并切换
              </button>
              <button className="btn btn-ghost" type="button" onClick={cancelCreateBranch}>
                取消
              </button>
            </form>
          )}
          {merging && (
            <form className="inline-form" onSubmit={submitMerge}>
              <select
                className="mono"
                value={mergeFrom}
                onChange={(e) => setMergeFrom(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && cancelMerge()}
                aria-label="要合并的分支"
              >
                <option value="" disabled>
                  {branches.isLoading ? '加载分支…' : '选择要合并的分支'}
                </option>
                <BranchChoices branches={branches.data} remote />
              </select>
              <span className="muted">合并到</span>
              <select
                className="mono"
                value={mergeInto}
                onChange={(e) => setMergeInto(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && cancelMerge()}
                aria-label="合并到的分支"
              >
                <option value="" disabled>
                  {branches.isLoading ? '加载分支…' : '选择目标分支'}
                </option>
                <BranchChoices branches={branches.data} remote={false} />
              </select>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={!mergeFrom.trim() || !mergeInto.trim() || mergeFrom.trim() === mergeInto.trim()}
              >
                合并
              </button>
              <button className="btn btn-ghost" type="button" onClick={cancelMerge}>
                取消
              </button>
            </form>
          )}
          {action.isPending && <span className="hint">执行中…</span>}
        </div>
      </div>

      <div className="git-subtabs">
        <div className="task-tabs" role="tablist" aria-label="Git 详情">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'changes'}
            className={tab === 'changes' ? 'on' : ''}
            onClick={() => setTab('changes')}
          >
            改动与贮藏{visibleCount > 0 || stashCount > 0 ? ` (${visibleCount}${stashCount > 0 ? ` · 贮藏 ${stashCount}` : ''})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={tab === 'history' ? 'on' : ''}
            onClick={() => setTab('history')}
          >
            提交历史
          </button>
        </div>
      </div>

      <div className="git-tabpanel" role="tabpanel">
        {tab === 'changes' ? (
          <WorktreePanel
            projectId={project.id}
            active={open}
            changes={changes}
            stashes={stashes}
            onRefresh={refreshAll}
          />
        ) : (
          <HistoryPanel
            projectId={project.id}
            branch={repoStatus?.ok ? repoStatus.data.branch : null}
            active={open}
          />
        )}
      </div>
    </CollapsibleCard>
  )
}

function BranchChoices({ branches, remote }: { branches?: BranchList; remote: boolean }) {
  return (
    <>
      <optgroup label="本地">
        {(branches?.local ?? []).map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </optgroup>
      {remote && (branches?.remote.length ?? 0) > 0 && (
        <optgroup label="远程">
          {branches?.remote.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  )
}
