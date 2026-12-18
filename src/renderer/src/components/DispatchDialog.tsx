import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { DEFAULT_MULTICA_WEB_URL } from '../../../shared/multicaWeb'
import { multicaWorktreeKey } from '../../../shared/aiTerminal'
import type { MulticaDispatchRequest, MulticaLocalCatalog, Prefs, TapdItem } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, refreshMultica, useMulticaWebIssues, useOpenMulticaIssue, useTerminalBinding, useWorktrees } from '../queries'
import { toast } from '../stores/toast'
import { FilterSelect } from './FilterSelect'
import { ExistingTarget, NewTarget, newWorktreeSelection, type TerminalTargetDraft } from './TerminalTargetFields'

const DEFAULT_AGENT = '前端开发'

interface Props {
  item: TapdItem
  initialDescription?: string
  repoId: string | undefined
  catalog: MulticaLocalCatalog
  prefs?: Prefs
  initialTitle?: string
  onClose(): void
}

export function DispatchDialog({ item, initialDescription, repoId, catalog, prefs, initialTitle, onClose }: Props) {
  const qc = useQueryClient()
  const openIssue = useOpenMulticaIssue()
  const { agents, projects } = catalog
  const lastAgent = prefs?.multica?.lastAgentId
  const [projectId, setProjectId] = useState(() => projects.find((p) => repoId && p.repoId === repoId)?.id ?? '')
  const [agentId, setAgentId] = useState(
    () => agents.find((a) => a.id === lastAgent)?.id ?? agents.find((a) => a.name === DEFAULT_AGENT)?.id ?? agents[0]?.id ?? ''
  )
  const [title, setTitle] = useState(initialTitle?.trim() || item.title)
  const [description, setDescription] = useState(initialDescription ?? '')
  const [busy, setBusy] = useState(false)
  const [skipDesigns, setSkipDesigns] = useState<string[]>([])
  const [skipApis, setSkipApis] = useState<string[]>([])
  const [issueId, setIssueId] = useState('')
  const [branchNote, setBranchNote] = useState('')
  const [worktreeMode, setWorktreeMode] = useState<'none' | 'worktree' | 'create'>('none')
  const [worktreeDraft, setWorktreeDraft] = useState<TerminalTargetDraft>({})
  const branchListId = useId()
  const issues = useMulticaWebIssues(DEFAULT_MULTICA_WEB_URL)
  const existing = (issues.data ?? []).filter((issue) => issue.status !== 'done' && issue.status !== 'cancelled' && !issue.tapdKey)
  const mappedRepoId = projects.find((project) => project.id === projectId)?.repoId
  const targetRepoId = issueId ? existing.find((issue) => issue.id === issueId)?.repoId : mappedRepoId
  const branchRepoId = targetRepoId ?? (issueId ? null : repoId)
  const worktrees = useWorktrees(branchRepoId ?? null, true)
  const branches = [...new Set((worktrees.data ?? []).flatMap((tree) => tree.branch ? [tree.branch] : []))]
  const worktreeKey = multicaWorktreeKey(item.key)
  const wantsWorktree = Boolean(targetRepoId) && worktreeMode !== 'none'
  const creatingWorktree = wantsWorktree && worktreeMode === 'create'
  const binding = useTerminalBinding(creatingWorktree ? worktreeKey : undefined)
  const targetKey = creatingWorktree ? worktreeKey : undefined
  const targets = useQuery({
    queryKey: qk.terminalTargets(targetRepoId ?? '', targetKey),
    queryFn: () => unwrap(api.tapd.terminalTargets(targetRepoId!, targetKey)),
    enabled: wantsWorktree && (!creatingWorktree || (binding.isSuccess && !binding.data)),
    retry: false
  })
  const plan = targets.data?.creation
  const newBranch = worktreeDraft.branch ?? plan?.branch ?? ''
  const baseRef = worktreeDraft.baseRef ?? plan?.suggestedBase ?? ''
  let worktree: MulticaDispatchRequest['worktree']
  const picked = targets.data?.worktrees.find((tree) => tree.cwd === worktreeDraft.pickedPath)
  if (wantsWorktree && worktreeMode === 'worktree' && picked && targets.isSuccess) {
    worktree = { mode: 'worktree', cwd: picked.cwd, branch: picked.branch, detachedHead: picked.detachedHead }
  } else if (creatingWorktree && binding.isSuccess) {
    if (binding.data?.projectId === mappedRepoId) worktree = { mode: 'bound' }
    else if (!binding.data) worktree = newWorktreeSelection(plan, newBranch, baseRef, worktreeDraft.checkoutExisting)
  }
  const align = useQuery({ queryKey: qk.align(item.key), queryFn: () => unwrap(api.align.list(item.key)) })
  const designs = align.data?.designs ?? []
  const apis = align.data?.apis ?? []
  const designCount = designs.filter((d) => !skipDesigns.includes(d.url)).length
  const apiCount = apis.filter((a) => !skipApis.includes(a.target)).length

  const toggle = (id: string, include: boolean, skipped: string[], setSkipped: (next: string[]) => void) => {
    setSkipped(include ? skipped.filter((x) => x !== id) : [...skipped, id])
  }

  const submit = async () => {
    if (busy || (wantsWorktree && !worktree)) return
    setBusy(true)
    try {
      const r = await unwrap(
        api.multica.dispatch({
          tapdKey: item.key,
          title: title.trim(),
          description,
          branchNote: branchNote.trim() || undefined,
          worktree,
          projectId: issueId ? null : projectId || null,
          agentId: issueId ? null : agentId || null,
          issueId: issueId || null,
          align: { skipDesigns, skipApis }
        })
      )
      toast.success(`已派到本机 ${r.issue.identifier}`, r.issue.title)
      if (r.warning) toast.failure(r.warning)
      qc.setQueryData(qk.multicaByTapd(item.key), r.issue)
      await qc.invalidateQueries({ queryKey: qk.prefs })
      await refreshMultica(qc, false)
      onClose()
      openIssue(r.issue.identifier, r.issue.url)
    } catch (e) {
      toast.error(e, '派单失败')
      if (creatingWorktree) await binding.refetch()
      if (worktree?.mode === 'worktree') {
        const latest = await targets.refetch()
        if (latest.isSuccess && !latest.data.worktrees.some((tree) => tree.cwd === worktree.cwd &&
          tree.branch === worktree.branch && tree.detachedHead === worktree.detachedHead)) setWorktreeDraft({})
      }
      setBusy(false)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal form" onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <h2>派给智能体</h2>
        <label>
          <span>挂到已有任务</span>
          <FilterSelect
            value={issueId}
            emptyLabel="新建一张任务"
            options={existing.map((issue) => ({
              value: issue.id,
              label: `${issue.identifier} ${issue.title}`,
              keywords: `${issue.identifier} ${issue.title} ${issue.projectTitle ?? ''}`
            }))}
            disabled={busy}
            onChange={(id) => { setIssueId(id); setBranchNote(''); setWorktreeMode('none'); setWorktreeDraft({}) }}
          />
          <small className="hint">留空会新建。已经关联过 TAPD 的任务不会出现在这里。</small>
          {issues.isPending && <small className="hint">正在读取本机任务…</small>}
          {issues.isError && <small className="warn-text">本机任务没读到，这次只能新建：{issues.error.message}</small>}
        </label>
        {!issueId && (
          <label>
            <span>标题</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
        )}
        <label>
          <span>描述</span>
          <textarea
            rows={5}
            value={description}
            placeholder={issueId ? '这段内容会作为评论写到选中的任务上' : '补充任务描述、复现步骤或具体修改要求（默认预填 TAPD 正文）…'}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {!issueId && (
          <>
            <label>
              <span>本机项目（{catalog.workspace.name}）</span>
              <FilterSelect
                value={projectId}
                emptyLabel="不归属项目"
                options={projects.map((p) => ({ value: p.id, label: p.title }))}
                disabled={busy}
                onChange={(id) => { setProjectId(id); setBranchNote(''); setWorktreeMode('none'); setWorktreeDraft({}) }}
              />
              {!projectId && <small className="warn-text">不归属项目时，智能体拿不到项目上下文（仓库目录等）</small>}
            </label>
            <label>
              <span>智能体</span>
              <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">暂不指派（只建单）</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <p className={agentId ? 'warn-text' : 'hint'}>
              {agentId ? '指派后智能体会在本机开始修改仓库代码。' : '不指派不会触发运行，之后可以在 multica 里指派。'}
            </p>
          </>
        )}
        {issueId && <p className="hint">不会改这张单的项目和指派，只补上 TAPD 关联和评论。</p>}
        {targetRepoId && (
          <label>
            <span>工作树备注</span>
            <select value={worktreeMode} disabled={busy} onChange={(e) => {
              const mode = e.target.value
              setWorktreeMode(mode === 'worktree' || mode === 'create' ? mode : 'none')
              setWorktreeDraft({})
            }}>
              <option value="none">不指定工作树</option>
              <option value="worktree">选择已有工作树</option>
              {!issueId && <option value="create">新建本地工作树</option>}
            </select>
          </label>
        )}
        {wantsWorktree && (
          <small className="hint">路径和分支只写入{issueId ? '已有任务的评论' : '新任务描述'}，不会改变 Multica 实际运行目录。</small>
        )}
        {wantsWorktree && worktreeMode === 'worktree' && (
          <>
            {targets.isPending && <small className="hint">读取已有工作树…</small>}
            {targets.isError && <p className="error-text">{targets.error.message} <button type="button" className="btn btn-small" onClick={() => void targets.refetch()}>刷新</button></p>}
            {targets.isSuccess && (targets.data.worktrees.length > 0
              ? <ExistingTarget worktrees={targets.data.worktrees} value={worktreeDraft.pickedPath ?? ''} disabled={busy}
                  onChange={(pickedPath) => setWorktreeDraft({ pickedPath })} />
              : <p className="hint">没有可用工作树。</p>)}
          </>
        )}
        {creatingWorktree && (
          <>
            {(binding.isPending || (!binding.data && binding.isSuccess && targets.isPending)) && <small className="hint">读取工作树设置…</small>}
            {binding.isError && <p className="error-text">{binding.error.message} <button type="button" className="btn btn-small" onClick={() => void binding.refetch()}>重试</button></p>}
            {targets.isError && !binding.data && <p className="error-text">{targets.error.message} <button type="button" className="btn btn-small" onClick={() => void targets.refetch()}>刷新</button></p>}
            {binding.data && (binding.data.projectId === mappedRepoId
              ? <small className="hint" style={{ overflowWrap: 'anywhere' }}>将复用已准备的工作树：{binding.data.branch} · {binding.data.cwd}</small>
              : <p className="error-text">此任务已在其他仓库准备工作树。请选择原项目，或取消发送工作树备注。</p>)}
            {!binding.data && plan && plan.baseRefs.length > 0 && (
              <NewTarget plan={plan} branch={newBranch} baseRef={baseRef} checkoutExisting={worktreeDraft.checkoutExisting} busy={busy} onChange={(patch) => setWorktreeDraft((prev) => ({ ...prev, ...patch }))} />
            )}
            {targets.isSuccess && !binding.data && !plan?.baseRefs.length && <p className="hint">找不到可用的基分支。</p>}
          </>
        )}
        {!wantsWorktree && <label>
          <span>分支备注（可选）</span>
          <input
            list={branches.length ? branchListId : undefined}
            value={branchNote}
            disabled={busy}
            maxLength={255}
            placeholder={branches.length ? '选择已有 worktree 分支，或手动输入' : '例如 feature/order-export'}
            onChange={(e) => setBranchNote(e.target.value)}
          />
          <datalist id={branchListId}>
            {branches.map((branch) => <option key={branch} value={branch} />)}
          </datalist>
          <small className="hint">仅写入{issueId ? '已有任务的评论' : '新任务描述'}，不会切换分支或工作树。</small>
        </label>}
        {align.isPending && <p className="hint">正在读取设计稿和接口…</p>}
        {align.isError && <p className="error-text">设计与接口没读到：{align.error.message}</p>}
        {(designs.length > 0 || apis.length > 0) && (
          <details className="align-dispatch">
            <summary>
              设计稿 {designCount} 个、接口 {apiCount} 个将随单发送
            </summary>
            {designs.map((d) => (
              <label key={d.url} className="checkbox">
                <input
                  type="checkbox"
                  checked={!skipDesigns.includes(d.url)}
                  onChange={(e) => toggle(d.url, e.target.checked, skipDesigns, setSkipDesigns)}
                />
                设计稿 · {d.name}
              </label>
            ))}
            {apis.map((a) => (
              <label key={a.target} className="checkbox">
                <input
                  type="checkbox"
                  checked={!skipApis.includes(a.target)}
                  onChange={(e) => toggle(a.target, e.target.checked, skipApis, setSkipApis)}
                />
                接口 · {a.title}
              </label>
            ))}
            <small className="hint">取消勾选只影响这次派单，不会从任务卡上删掉</small>
          </details>
        )}
        <div className="button-row">
          <button autoFocus className="btn btn-primary" disabled={busy || align.isPending || (!issueId && !title.trim()) || (wantsWorktree && !worktree)} onClick={submit}>
            {busy ? '派单中…' : issueId ? '挂到这张单' : '确认派单'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
