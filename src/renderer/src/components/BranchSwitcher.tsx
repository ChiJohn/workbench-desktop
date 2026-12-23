import { useEffect, useRef, useState } from 'react'
import { useBranches, useGitAction } from '../queries'
import { toast } from '../stores/toast'

interface Props {
  projectId: string
  projectName: string
  branch: string | null
}

function BranchRow({ name, active, onChoose }: { name: string; active: boolean; onChoose(name: string): void }) {
  return (
    <div className={`dropdown-item-row${active ? ' active' : ''}`}>
      <button className="dropdown-item mono" type="button" onClick={() => onChoose(name)}>
        {name}
      </button>
      <button
        className="icon-btn branch-copy-btn"
        type="button"
        title={`复制 ${name}`}
        onClick={(e) => {
          e.stopPropagation()
          void copyBranchName(name)
        }}
      >
        ⧉
      </button>
    </div>
  )
}

async function copyBranchName(name: string | null) {
  if (!name) return
  try {
    await navigator.clipboard.writeText(name)
    toast.success('已复制分支名', name)
  } catch (e) {
    toast.error(e, '复制分支名失败')
  }
}

export function BranchSwitcher({ projectId, projectName, branch }: Props) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const branches = useBranches(projectId, open)
  const action = useGitAction()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const query = filter.trim().toLowerCase()
  const match = (name: string) => name.toLowerCase().includes(query)
  const local = (branches.data?.local ?? []).filter(match)
  const remote = (branches.data?.remote ?? []).filter(match)

  const choose = (name: string) => {
    setOpen(false)
    setFilter('')
    if (name === branch) return
    if (!window.confirm(`确认切换分支？\n\n项目：${projectName}\n${branch ?? '(detached)'}  →  ${name}`)) return
    action.mutate({ kind: 'checkout', id: projectId, branch: name })
  }

  return (
    <div className="branch-switcher" ref={ref}>
      <button
        className="btn mono branch-trigger"
        type="button"
        disabled={action.isPending}
        title={branch ?? undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="branch-trigger-label">{action.isPending ? '切换中…' : (branch ?? '(detached)')}</span>
        <span className="branch-trigger-caret">▾</span>
      </button>
      {branch && (
        <button
          className="btn btn-small btn-ghost branch-copy-inline-btn"
          type="button"
          title={`复制分支名：${branch}`}
          onClick={() => void copyBranchName(branch)}
        >
          复制
        </button>
      )}
      {open && (
        <div className="dropdown">
          <input autoFocus placeholder="过滤分支" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="dropdown-list">
            {branches.isLoading && <div className="hint">加载中…</div>}
            {branches.error && <div className="error-text">{branches.error.message}</div>}
            {local.map((name) => (
              <BranchRow key={name} name={name} active={name === branch} onChoose={choose} />
            ))}
            {remote.length > 0 && <div className="dropdown-label">远程</div>}
            {remote.map((name) => (
              <BranchRow key={name} name={name} active={name === branch} onChoose={choose} />
            ))}
            {branches.data && local.length === 0 && remote.length === 0 && <div className="hint">没有匹配的分支</div>}
          </div>
        </div>
      )}
    </div>
  )
}
