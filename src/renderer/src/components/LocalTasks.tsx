import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { LocalTask, LocalTaskStatus, MulticaLocalCatalog, Prefs } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, useMulticaLocalCatalog, useOpenMulticaIssue, usePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { FilterSelect } from './FilterSelect'

const DEFAULT_AGENT = '前端开发'

const STATUS_LABELS: Record<LocalTaskStatus, string> = {
  todo: '待处理',
  doing: '进行中',
  done: '已完成'
}

function taskTime(stamp: number): string {
  const date = new Date(stamp)
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  const hours = `${date.getHours()}`.padStart(2, '0')
  const minutes = `${date.getMinutes()}`.padStart(2, '0')
  return `${month}-${day} ${hours}:${minutes}`
}

export function LocalTasks() {
  const catalog = useMulticaLocalCatalog()
  const prefs = usePrefs()
  const openIssue = useOpenMulticaIssue()
  const [items, setItems] = useState<LocalTask[]>([])
  const target = useUi((s) => s.localTaskTarget)
  const targetRow = useRef<HTMLDivElement>(null)
  const targetExists = items.some((item) => item.id === target?.id)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [dispatching, setDispatching] = useState<LocalTask | null>(null)
  const [editing, setEditing] = useState<Pick<LocalTask, 'id' | 'title' | 'note'> | null>(null)
  const [deleted, setDeleted] = useState<LocalTask[]>([])
  const mutation = useRef(false)

  useEffect(() => {
    void unwrap(api.localTask.list())
      .then(setItems)
      .catch((error) => toast.error(error, '读取自建任务失败'))
  }, [target])

  useEffect(() => {
    if (targetExists) targetRow.current?.scrollIntoView({ block: 'nearest' })
  }, [target, targetExists])

  const mutate = async (operation: () => Promise<LocalTask[]>, errorLabel: string, onDone?: () => void) => {
    if (mutation.current) return
    mutation.current = true
    setBusy(true)
    try {
      setItems(await operation())
      onDone?.()
    } catch (error) {
      toast.error(error, errorLabel)
    } finally {
      mutation.current = false
      setBusy(false)
    }
  }

  const create = () => {
    if (!title.trim()) return
    return mutate(() => unwrap(api.localTask.add({ title: title.trim(), note })), '创建失败', () => {
      setTitle('')
      setNote('')
    })
  }
  const lastDeleted = deleted.at(-1)

  return (
    <>
      <form
        className="local-task-create"
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <input placeholder="任务标题" value={title} onChange={(event) => setTitle(event.target.value)} />
        <input className="local-task-note" placeholder="补充说明，可选" value={note} onChange={(event) => setNote(event.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || !title.trim()}>
          {busy ? '创建中…' : '创建'}
        </button>
      </form>
      {lastDeleted && (
        <div className="button-row" role="status">
          <span>已删除「{lastDeleted.title}」</span>
          <button className="btn btn-small" type="button" disabled={busy} onClick={() => void mutate(
            () => unwrap(api.localTask.restore(lastDeleted.id)), '撤销失败', () => setDeleted((items) => items.slice(0, -1))
          )}>撤销删除</button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="hint">还没有自建任务。写个标题就可以建一条，只保存在这台电脑上。</p>
      ) : (
        <div className="local-task-list">
          {items.map((item) => (
            <div
              key={item.id}
              ref={item.id === target?.id ? targetRow : undefined}
              className={`task-row local-task-row${item.status === 'done' ? ' done' : ''}${item.id === target?.id ? ' command-target-row' : ''}`}
            >
              {editing?.id === item.id ? (
                <form className="local-task-inline-edit" onSubmit={(event) => {
                  event.preventDefault()
                  if (editing.title.trim()) void mutate(() => unwrap(api.localTask.update(editing)), '保存失败', () => setEditing(null))
                }} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) setEditing(null) }}>
                  <input aria-label="任务标题" autoFocus value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
                  <input aria-label="任务说明" value={editing.note} onChange={(event) => setEditing({ ...editing, note: event.target.value })} />
                  <button className="btn btn-small btn-primary" type="submit" disabled={busy || !editing.title.trim()}>保存</button>
                  <button className="btn btn-small" type="button" disabled={busy} onClick={() => setEditing(null)}>取消</button>
                </form>
              ) : <>
              <select
                className="local-task-status"
                value={item.status}
                aria-label="任务状态"
                disabled={busy}
                onChange={(event) => {
                  const status = event.target.value as LocalTaskStatus
                  void mutate(() => unwrap(api.localTask.update({ id: item.id, status })), '修改状态失败')
                }}
              >
                {(Object.keys(STATUS_LABELS) as LocalTaskStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
              <span className="task-title" title={item.note || item.title}>
                <span className="local-task-name">{item.title}</span>
                {item.note ? <small className="local-task-detail">{item.note}</small> : null}
              </span>
              <span className="muted mono task-time">{taskTime(item.createdAt)}</span>
              {item.issue ? (
                <button className="btn btn-small btn-ghost" type="button" onClick={() => openIssue(item.issue!)}>
                  {item.issue}
                </button>
              ) : (
                <button className="btn btn-small" type="button" disabled={busy || !catalog.data} onClick={() => setDispatching(item)}>
                  派单
                </button>
              )}
              <button className={`icon-btn star${item.pinned ? ' on' : ''}`} type="button" title={item.pinned ? '取消置顶' : '置顶'} aria-label="置顶" aria-pressed={!!item.pinned} disabled={busy} onClick={() => void mutate(
                () => unwrap(api.localTask.update({ id: item.id, pinned: !item.pinned })), '修改置顶失败'
              )}>{item.pinned ? '★' : '☆'}</button>
              <button className="btn btn-small btn-ghost" type="button" disabled={busy} onClick={() => setEditing({ id: item.id, title: item.title, note: item.note })}>编辑</button>
              <button className="icon-btn" type="button" title="删除" aria-label="删除任务" disabled={busy} onClick={() => void mutate(
                () => unwrap(api.localTask.remove(item.id)), '删除失败', () => setDeleted((items) => [...items.slice(-19), item])
              )}>
                ×
              </button>
              </>}
            </div>
          ))}
        </div>
      )}
      {catalog.error && <p className="error-text">{catalog.error.message}</p>}
      {dispatching && catalog.data && (
        <LocalTaskDispatch
          item={dispatching}
          catalog={catalog.data}
          prefs={prefs.data}
          onClose={() => setDispatching(null)}
          onDone={(next) => {
            setItems(next)
            setDispatching(null)
          }}
        />
      )}
    </>
  )
}

function LocalTaskDispatch({
  item,
  catalog,
  prefs,
  onClose,
  onDone
}: {
  item: LocalTask
  catalog: MulticaLocalCatalog
  prefs?: Prefs
  onClose(): void
  onDone(items: LocalTask[]): void
}) {
  const qc = useQueryClient()
  const { agents, projects } = catalog
  const lastAgent = prefs?.multica?.lastAgentId
  const [title, setTitle] = useState(item.title)
  const [description, setDescription] = useState(item.note || item.title)
  const [projectId, setProjectId] = useState('')
  const [agentId, setAgentId] = useState(
    () => agents.find((agent) => agent.id === lastAgent)?.id ?? agents.find((agent) => agent.name === DEFAULT_AGENT)?.id ?? ''
  )
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      const next = await unwrap(
        api.localTask.dispatch({
          id: item.id,
          title: title.trim() || item.title,
          description: description.trim() || item.note || item.title,
          projectId: projectId || null,
          agentId: agentId || null
        })
      )
      toast.success('已派到本机', title.trim() || item.title)
      await qc.invalidateQueries({ queryKey: qk.prefs })
      await qc.invalidateQueries({ queryKey: qk.multicaLocal })
      onDone(next)
    } catch (error) {
      toast.error(error, '派单失败')
      setBusy(false)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="modal form" onKeyDown={(event) => event.key === 'Escape' && !busy && onClose()}>
        <h2>派给智能体</h2>
        <label>
          <span>标题</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          <span>描述</span>
          <textarea rows={4} value={description} placeholder="补充任务背景、涉及页面或具体实现要求…" onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label>
          <span>本机项目（{catalog.workspace.name}）</span>
          <FilterSelect
            value={projectId}
            emptyLabel="不归属项目"
            options={projects.map((project) => ({ value: project.id, label: project.title }))}
            onChange={setProjectId}
          />
        </label>
        <label>
          <span>智能体</span>
          <select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
            <option value="">暂不指派（只建单）</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <p className={agentId ? 'warn-text' : 'hint'}>{agentId ? '指派后智能体会在本机开始处理。' : '不指派不会触发运行。'}</p>
        <div className="button-row">
          <button className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
            {busy ? '派单中…' : '派单'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
