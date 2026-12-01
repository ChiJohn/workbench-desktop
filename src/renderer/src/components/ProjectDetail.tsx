import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { StatusMap } from '../../../shared/ipc'
import type { BranchList, OpenerKind, Prefs, Project } from '../../../shared/types'
import { api, unwrap } from '../api'
import { relativeTime, TYPE_LABELS } from '../format'
import { openWith, qk, useBranches, useGitAction, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { BranchSwitcher } from './BranchSwitcher'
import { CollapsibleCard } from './CollapsibleCard'
import { ReleaseCard } from './ReleaseCard'
import { RepoAgentCard } from './RepoAgentCard'
import { CnbCard } from './CnbCard'
import { UaCard } from './UaCard'
import { ScriptList } from './ScriptList'
import { HistoryCard } from './HistoryCard'
import { WorktreeCard } from './WorktreeCard'
import { WorktreeSwitch } from './WorktreeSwitch'

const OPENER_LABELS: Record<OpenerKind, string> = {
  cursor: 'Cursor IDE',
  terminal: '终端',
  explorer: '资源管理器',
  wechat: '微信开发者工具'
}

async function openRemote(projectId: string) {
  try {
    const url = await unwrap(api.git.remoteWeb(projectId))
    if (!url) {
      toast.error(new Error('这个仓库没有可打开的远程地址'), '打开失败')
      return
    }
    await unwrap(api.app.openExternal(url))
  } catch (e) {
    toast.error(e, '打开失败')
  }
}

interface Props {
  project: Project
  status?: StatusMap
  prefs?: Prefs
}

export function ProjectDetail({ project, status, prefs }: Props) {
  const action = useGitAction()
  const savePrefs = useSavePrefs()
  const qc = useQueryClient()
  const clearProject = useUi((s) => s.clearProject)
  const openEditor = useUi((s) => s.openProjectEditor)
  const [newBranch, setNewBranch] = useState<string | null>(null)
  const [baseBranch, setBaseBranch] = useState('')
  const [merging, setMerging] = useState(false)
  const [mergeFrom, setMergeFrom] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const creating = newBranch !== null
  const branches = useBranches(project.id, creating || merging)
  const repoPrefs = prefs?.repos[project.id] ?? {}
  const r = status?.[project.id]
  const openers: OpenerKind[] =
    project.type === 'miniapp' ? ['cursor', 'terminal', 'explorer', 'wechat'] : ['cursor', 'terminal', 'explorer']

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
    setMergeInto(r?.ok && r.data.branch ? r.data.branch : '')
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
    <div className="page">
      <div className="page-header">
        <h1>{project.name}</h1>
        <span className="badge">{TYPE_LABELS[project.type]}</span>
        <button
          className={`icon-btn star${repoPrefs.pinned ? ' on' : ''}`}
          title={repoPrefs.pinned ? '取消置顶' : '置顶'}
          onClick={() => savePrefs.mutate({ repos: { [project.id]: { pinned: !repoPrefs.pinned } } })}
        >
          {repoPrefs.pinned ? '★' : '☆'}
        </button>
        <div className="header-actions">
          <button className="btn btn-ghost" type="button" onClick={() => clearProject()}>
            关闭
          </button>
          <button className="btn" type="button" onClick={() => openEditor({ mode: 'edit', id: project.id })}>
            编辑
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              if (!window.confirm(`移除「${project.name}」？\n只从 项目.md 删除这一行，代码和笔记都保留。`)) return
              void unwrap(api.project.remove(project.id))
                .then(async () => {
                  await qc.invalidateQueries({ queryKey: qk.registry })
                  clearProject()
                  toast.success('已移除')
                })
                .catch((e) => toast.error(e, '移除失败'))
            }}
          >
            移除
          </button>
        </div>
      </div>
      <div className="repo-path mono">{project.repoPath}</div>
      {project.note && <div className="hint">{project.note}</div>}

      {!project.available ? (
        <div className="card error-text">项目不可用：{project.unavailableReason}</div>
      ) : (
        <>
          <section className="card">
            <div className="status-line">
              {r?.ok ? (
                <>
                  <BranchSwitcher projectId={project.id} projectName={project.name} branch={r.data.branch} />
                  {r.data.upstream ? (
                    <span className="mono" title={r.data.upstream}>
                      ↑{r.data.ahead} <span className={r.data.behind ? 'error-text' : ''}>↓{r.data.behind}</span>
                    </span>
                  ) : (
                    <span className="muted">无上游</span>
                  )}
                  <span className={r.data.changes ? 'warn-text' : 'muted'}>改动 {r.data.changes}</span>
                </>
              ) : r && !r.ok ? (
                <span className="error-text" title={r.error.detail}>
                  {r.error.message}
                </span>
              ) : (
                <span className="muted">读取状态…</span>
              )}
            </div>
            <WorktreeSwitch projectId={project.id} repoPath={project.repoPath} />
            {r?.ok && (
              <div className="last-commit">
                {r.data.lastCommit ? (
                  <>
                    <span className="mono muted">{r.data.lastCommit.hash}</span> {r.data.lastCommit.subject}
                    <span className="muted">（{relativeTime(r.data.lastCommit.timestamp)}）</span>
                  </>
                ) : (
                  <span className="muted">暂无提交</span>
                )}
              </div>
            )}

            <div className="button-row">
              {openers.map((o) => (
                <button key={o} className="btn" onClick={() => openWith(project.id, o)}>
                  {OPENER_LABELS[o]}
                </button>
              ))}
              <button className="btn" onClick={() => void openRemote(project.id)}>
                去远程仓库
              </button>
              <label className="inline-field">
                双击打开
                <select
                  value={repoPrefs.defaultOpener ?? 'cursor'}
                  onChange={(e) =>
                    savePrefs.mutate({ repos: { [project.id]: { defaultOpener: e.target.value as OpenerKind } } })
                  }
                >
                  {openers.map((o) => (
                    <option key={o} value={o}>
                      {OPENER_LABELS[o]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="button-row">
              <button
                className="btn"
                disabled={action.isPending}
                onClick={() => {
                  const branch = r?.ok ? (r.data.branch ?? '(detached)') : '当前分支'
                  if (window.confirm(`确认 pull？\n\n项目：${project.name}\n分支：${branch}（仅快进合并）`)) {
                    action.mutate({ kind: 'pull', id: project.id })
                  }
                }}
              >
                pull
              </button>
              <button
                className="btn"
                disabled={action.isPending}
                onClick={() => {
                  const branch = r?.ok ? (r.data.branch ?? '(detached)') : '当前分支'
                  const ahead = r?.ok ? r.data.ahead : 0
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
                disabled={action.isPending}
                onClick={() => action.mutate({ kind: 'fetch', id: project.id })}
              >
                fetch
              </button>
              {!creating && !merging && (
                <>
                  <button className="btn" disabled={action.isPending} onClick={openCreateBranch}>
                    新建分支
                  </button>
                  <button className="btn" disabled={action.isPending} onClick={openMerge}>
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

            {project.type === 'miniapp' && (
              <label className="inline-field wide">
                小程序根目录
                <input
                  className="mono"
                  placeholder="相对当前项目目录，如 apps/Travel/dist；留空则自动查找"
                  defaultValue={repoPrefs.miniprogramRoot ?? ''}
                  key={project.id}
                  onBlur={(e) => {
                    const value = e.target.value.trim() || undefined
                    if (value !== repoPrefs.miniprogramRoot) {
                      savePrefs.mutate({ repos: { [project.id]: { miniprogramRoot: value } } })
                    }
                  }}
                />
              </label>
            )}
          </section>

          <WorktreeCard key={project.id} projectId={project.id} changeCount={r?.ok ? r.data.changes : undefined} />

          <HistoryCard projectId={project.id} branch={r?.ok ? r.data.branch : null} />

          {project.type === 'miniapp' && (
            <CollapsibleCard storageKey="release" title="小程序发版">
              <ReleaseCard key={project.id} project={project} prefs={prefs} />
            </CollapsibleCard>
          )}

          <CollapsibleCard storageKey="scripts" title="脚本">
            <ScriptList projectId={project.id} prefs={prefs} />
          </CollapsibleCard>

          <RepoAgentCard project={project} />

          <CnbCard projectId={project.id} branch={r?.ok ? r.data.branch : null} />

          <UaCard
            projectId={project.id}
            available={project.available}
            headCommit={r?.ok ? (r.data.lastCommit?.hash ?? null) : null}
          />
        </>
      )}
    </div>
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
