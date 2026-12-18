import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_MULTICA_WEB_URL, multicaIssuePage } from '../../../shared/multicaWeb'
import type { MulticaLocalCatalog, Prefs, TodoItem } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, noteLinkedClose, useMulticaLocalCatalog, useOpenMulticaIssue, useRegistry } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { FilterSelect } from './FilterSelect'
import { TerminalDispatchDialog } from './TerminalDispatchDialog'

const DEFAULT_AGENT = '前端开发'

export function TodoPanel({ prefs, composeTick = 0 }: { prefs?: Prefs; composeTick?: number }) {
  const qc = useQueryClient()
  const catalog = useMulticaLocalCatalog()
  const registry = useRegistry()
  const openIssue = useOpenMulticaIssue()
  const [items, setItems] = useState<TodoItem[]>([])
  const target = useUi((s) => s.todoTarget)
  const targetRow = useRef<HTMLDivElement>(null)
  const targetExists = items.some((item) => item.id === target?.id)
  const [draft, setDraft] = useState('')
  const draftRef = useRef<HTMLInputElement>(null)
  const [dispatching, setDispatching] = useState<TodoItem | null>(null)
  const [terminalTodo, setTerminalTodo] = useState<TodoItem | null>(null)

  const reload = async () => setItems(await unwrap(api.todo.list()))

  useEffect(() => {
    void reload().catch((e) => toast.error(e, '读取待办失败'))
  }, [])

  useEffect(() => {
    if (targetExists) targetRow.current?.scrollIntoView({ block: 'nearest' })
  }, [target, targetExists])

  useEffect(() => {
    if (!composeTick) return
    const focus = window.setTimeout(() => draftRef.current?.focus(), 0)
    return () => window.clearTimeout(focus)
  }, [composeTick])

  const add = async () => {
    const text = draft.trim()
    if (!text) return
    try {
      setItems(await unwrap(api.todo.add(text)))
      setDraft('')
    } catch (e) {
      toast.error(e, '添加失败')
    }
  }

  const toggle = async (id: string) => {
    try {
      const result = await unwrap(api.todo.toggle(id))
      setItems(result.items)
      await noteLinkedClose(qc, result.close)
    } catch (e) {
      toast.error(e, '更新失败')
    }
  }

  const remove = async (id: string) => {
    try {
      setItems(await unwrap(api.todo.remove(id)))
    } catch (e) {
      toast.error(e, '删除失败')
    }
  }

  return (
    <div className="todo-panel">
      <div className="todo-list">
        {items.length === 0 && <p className="hint">还没有待办</p>}
        {items.map((item) => (
          <div
            key={item.id}
            ref={item.id === target?.id ? targetRow : undefined}
            className={`todo-row${item.done ? ' done' : ''}${item.id === target?.id ? ' command-target-row' : ''}`}
          >
            <input type="checkbox" checked={item.done} onChange={() => toggle(item.id)} />
            <span className="todo-text" title={item.text}>
              {item.text}
            </span>
            {item.issue ? (
              <button
                className="btn btn-small btn-ghost"
                onClick={() =>
                  openIssue(item.issue!, multicaIssuePage(DEFAULT_MULTICA_WEB_URL, item.issue!, catalog.data?.workspace.slug))
                }
              >
                {item.issue}
              </button>
            ) : (
              <>
                <button className="btn btn-small" onClick={() => setTerminalTodo(item)} title="在底部终端拉起 AI 处理">
                  终端 AI
                </button>
                <button className="btn btn-small" disabled={!catalog.data} onClick={() => setDispatching(item)}>
                  派单
                </button>
              </>
            )}
            <button className="icon-btn" title="删除" onClick={() => remove(item.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
      <input
        ref={draftRef}
        className="todo-input"
        value={draft}
        placeholder="添加待办，回车保存"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void add()
        }}
      />
      {catalog.error && <p className="error-text">{catalog.error.message}</p>}
      {dispatching && catalog.data && (
        <TodoDispatch
          item={dispatching}
          catalog={catalog.data}
          prefs={prefs}
          onClose={() => setDispatching(null)}
          onDone={async (next) => {
            setItems(next)
            setDispatching(null)
          }}
        />
      )}
      {terminalTodo && (
        <TerminalDispatchDialog
          initialTitle={terminalTodo.text}
          initialDescription={terminalTodo.text}
          projects={registry.data?.projects ?? []}
          onClose={() => setTerminalTodo(null)}
        />
      )}
    </div>
  )
}

function TodoDispatch({
  item,
  catalog,
  prefs,
  onClose,
  onDone
}: {
  item: TodoItem
  catalog: MulticaLocalCatalog
  prefs?: Prefs
  onClose(): void
  onDone(items: TodoItem[]): void
}) {
  const qc = useQueryClient()
  const { agents, projects } = catalog
  const lastAgent = prefs?.multica?.lastAgentId
  const [title, setTitle] = useState(item.text)
  const [description, setDescription] = useState(item.text)
  const [projectId, setProjectId] = useState('')
  const [agentId, setAgentId] = useState(
    () => agents.find((a) => a.id === lastAgent)?.id ?? agents.find((a) => a.name === DEFAULT_AGENT)?.id ?? ''
  )
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      const next = await unwrap(
        api.todo.dispatch({
          id: item.id,
          title: title.trim() || item.text,
          description: description.trim() || item.text,
          projectId: projectId || null,
          agentId: agentId || null
        })
      )
      toast.success('已派到本机', title.trim() || item.text)
      await qc.invalidateQueries({ queryKey: qk.prefs })
      await qc.invalidateQueries({ queryKey: qk.multicaLocal })
      onDone(next)
    } catch (e) {
      toast.error(e, '派单失败')
      setBusy(false)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal form" onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <h2>派给智能体</h2>
        <label>
          <span>标题</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>描述</span>
          <textarea
            rows={4}
            value={description}
            placeholder="补充任务背景、涉及页面或具体实现要求…"
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label>
          <span>本机项目（{catalog.workspace.name}）</span>
          <FilterSelect
            value={projectId}
            emptyLabel="不归属项目"
            options={projects.map((p) => ({ value: p.id, label: p.title }))}
            onChange={setProjectId}
          />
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
          {agentId ? '指派后智能体会在本机开始处理。' : '不指派不会触发运行。'}
        </p>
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
