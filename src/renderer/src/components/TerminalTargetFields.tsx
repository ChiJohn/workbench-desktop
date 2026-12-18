import type { UseQueryResult } from '@tanstack/react-query'
import type {
  Project, TerminalExecutionMode, TerminalTarget, TerminalTargetOption, TerminalTargetOptions, TerminalTargetSelection, TerminalTaskBinding
} from '../../../shared/types'
import { FilterSelect } from './FilterSelect'

export interface TerminalTargetDraft {
  projectId?: string
  mode?: TerminalExecutionMode | 'create'
  pickedPath?: string
  branch?: string
  baseRef?: string
  checkoutExisting?: boolean
  saveDefault?: boolean
  rebind?: boolean
}

export function newWorktreeSelection(
  plan: TerminalTargetOptions['creation'], branch: string, baseRef: string, checkoutExisting?: boolean
): Extract<TerminalTargetSelection, { mode: 'create' }> | undefined {
  if (!plan?.baseRefs.includes(baseRef)) return
  const taskBranch = checkoutExisting ? baseRef.slice('refs/heads/'.length) : branch.trim()
  if (!taskBranch || (checkoutExisting && (!baseRef.startsWith('refs/heads/') || plan.checkedOutBranches.includes(taskBranch)))) return
  return { mode: 'create', cwd: plan.cwd, branch: taskBranch, baseRef, checkoutExisting }
}

export function terminalTargetRevision(target: TerminalTarget): string {
  return target.branch ?? (target.detachedHead ? `分离 HEAD · ${target.detachedHead}` : '分离 HEAD')
}

interface Props {
  busy: boolean
  projects: Project[]
  projectId: string
  mode: NonNullable<TerminalTargetDraft['mode']>
  preview?: TerminalTargetOption | null
  branch: string
  baseRef: string
  draft: TerminalTargetDraft
  bindingQuery: UseQueryResult<TerminalTaskBinding | null>
  targets: UseQueryResult<TerminalTargetOptions>
  bindingRequired: boolean
  onChange(next: TerminalTargetDraft): void
}

function BoundTarget({ target, available, busy, onRebind }: {
  target: TerminalTaskBinding
  available: boolean
  busy: boolean
  onRebind(): void
}) {
  return (
    <div>
      <p className="hint" style={{ overflowWrap: 'anywhere' }}>已绑定：{terminalTargetRevision(target)} · {target.cwd}</p>
      {!available && <p className="error-text">原项目不可用，请更换执行目录。</p>}
      <button type="button" className="btn btn-small" disabled={busy} onClick={onRebind}>更换执行目录</button>
    </div>
  )
}

export function ExistingTarget({ worktrees, value, disabled, onChange }: {
  worktrees: TerminalTargetOption[]
  value: string
  disabled: boolean
  onChange(path: string): void
}) {
  return (
    <label>
      <span>选择工作树</span>
      <FilterSelect
        value={value}
        emptyLabel="请选择工作树"
        placeholder="按分支或路径选择"
        options={worktrees.map((tree) => ({
          value: tree.cwd,
          label: `${terminalTargetRevision(tree)} · ${tree.cwd}${tree.changes ? ` · ${tree.changes} 处改动` : ''}${tree.occupiedBy.length ? ' · 已有任务绑定' : ''}`
        }))}
        disabled={disabled}
        onChange={onChange}
      />
    </label>
  )
}

export function NewTarget({ plan, branch, baseRef, checkoutExisting = false, busy, onChange }: {
  plan: NonNullable<TerminalTargetOptions['creation']>
  branch: string
  baseRef: string
  checkoutExisting?: boolean
  busy: boolean
  onChange(patch: TerminalTargetDraft): void
}) {
  const refs = checkoutExisting ? plan.baseRefs.filter((ref) => ref.startsWith('refs/heads/')) : plan.baseRefs
  const occupied = (ref: string) => checkoutExisting && plan.checkedOutBranches.includes(ref.slice('refs/heads/'.length))
  return (
    <>
      <label>
        <span>分支方式</span>
        <select value={checkoutExisting ? 'existing' : 'new'} disabled={busy} onChange={(e) => {
          const existing = e.target.value === 'existing'
          onChange({ checkoutExisting: existing, baseRef: existing ? '' : undefined })
        }}>
          <option value="new">从已有分支创建新分支</option>
          <option value="existing">直接使用已有本地分支</option>
        </select>
      </label>
      <label>
        <span>{checkoutExisting ? '现有本地分支' : '基分支（本地或远程跟踪）'}</span>
        <FilterSelect
          value={baseRef}
          emptyLabel="请选择分支"
          placeholder="搜索分支"
          options={refs.map((ref) => ({
            value: ref, label: ref.replace(/^refs\/heads\//, '本地 · ').replace(/^refs\/remotes\//, '远程跟踪 · ') +
              (occupied(ref) ? ' · 已在其他工作树检出' : '')
          }))}
          disabled={busy}
          onChange={(ref) => onChange({ baseRef: ref })}
        />
      </label>
      {occupied(baseRef) && <p className="hint">该分支已有工作树，请使用原工作树或选择其他分支。</p>}
      {!checkoutExisting && <label>
        <span>新分支</span>
        <input value={branch} disabled={busy} onChange={(e) => onChange({ branch: e.target.value })} />
      </label>}
      <p className="hint" style={{ overflowWrap: 'anywhere' }}>将创建在 {plan.cwd}。不会切换主目录的分支，也不会拉取远程。</p>
    </>
  )
}

function TargetPreview({ preview }: { preview: TerminalTargetOption }) {
  return (
    <>
      <p className="hint" style={{ overflowWrap: 'anywhere' }}>
        {terminalTargetRevision(preview)} · {preview.cwd} · {preview.changes ? `${preview.changes} 处未提交改动` : '工作区干净'}
      </p>
      {preview.occupiedBy.length > 0 && <p className="hint">这个目录还绑定了 {preview.occupiedBy.length} 个任务，并行修改可能冲突。</p>}
    </>
  )
}

export function TerminalTargetFields({
  busy, projects, projectId, draft, mode, preview, branch, baseRef, bindingQuery, targets, bindingRequired, onChange
}: Props) {
  const binding = bindingQuery.data
  const available = projects.some((p) => p.id === projectId)
  const options = targets.data
  const set = (patch: TerminalTargetDraft) => onChange({ ...draft, ...patch })
  if (bindingRequired && bindingQuery.isPending) return <p className="hint">读取任务绑定…</p>
  if (bindingQuery.isError) {
    return <p className="error-text">{bindingQuery.error.message} <button type="button" className="btn btn-small" onClick={() => void bindingQuery.refetch()}>重试</button></p>
  }
  if (binding && !draft.rebind) return <BoundTarget target={binding} available={available} busy={busy} onRebind={() => set({ rebind: true })} />
  return (
    <>
      <label>
        <span>目标代码仓库</span>
        <FilterSelect
          value={projectId}
          disabled={busy}
          options={projects.map((p) => ({ value: p.id, label: `${p.name}（${p.repoPath}）`, keywords: p.repoPath }))}
          onChange={(id) => onChange({ projectId: id, rebind: draft.rebind })}
        />
      </label>
      <label>
        <span>执行目录</span>
        <select value={mode} disabled={busy || !options} onChange={(e) => set({ mode: e.target.value as Props['mode'], saveDefault: false })}>
          <option value="in_place">就地执行（项目当前目录）</option>
          <option value="worktree">使用已有 worktree</option>
          {options?.creation && <option value="create">为本任务新建 worktree</option>}
        </select>
      </label>
      {mode === 'worktree' && options && <ExistingTarget worktrees={options.worktrees} value={draft.pickedPath ?? ''} disabled={busy} onChange={(path) => set({ pickedPath: path })} />}
      {mode === 'in_place' && options && !preview && <p className="error-text">项目当前目录不可用，请选择其他工作树。</p>}
      {mode === 'create' && options?.creation && <NewTarget plan={options.creation} branch={branch} baseRef={baseRef} checkoutExisting={draft.checkoutExisting} busy={busy} onChange={set} />}
      {available && targets.isPending && <p className="hint">读取仓库工作树…</p>}
      {targets.isError && <p className="error-text">{targets.error.message} <button type="button" className="btn btn-small" onClick={() => void targets.refetch()}>刷新目录</button></p>}
      {preview && <TargetPreview preview={preview} />}
      {options && mode !== 'create' && mode !== options.defaultMode && (
        <label className="checkbox-row">
          <input type="checkbox" checked={Boolean(draft.saveDefault)} disabled={busy} onChange={(e) => set({ saveDefault: e.target.checked })} />
          设为该项目的终端派单默认模式
        </label>
      )}
      {draft.rebind && <button type="button" className="btn btn-small" disabled={busy} onClick={() => set({ rebind: false })}>保留原目录</button>}
    </>
  )
}
