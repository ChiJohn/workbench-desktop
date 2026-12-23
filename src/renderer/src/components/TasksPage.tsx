import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { returnsOwnerToCreator } from '../../../core/tapd/closing'
import type { Prefs, Project, TapdBoard, TapdItem, TapdKind, TapdStatus } from '../../../shared/types'
import { api, unwrap } from '../api'
import { clockTime, statusTone } from '../format'
import { noteLinkedClose, qk, refreshTapdBoard, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { FilterSelect } from './FilterSelect'
import { LocalTasks } from './LocalTasks'
import { TaskDetail } from './TaskDetail'

export const KIND_LABELS: Record<TapdKind, string> = { story: '需求', bug: '缺陷', task: '任务' }
const KINDS: TapdKind[] = ['story', 'bug', 'task']

interface Group {
  key: string
  workspaceName: string
  iterationId: string | null
  iterationName: string | null
  items: TapdItem[]
}

function groupItems(items: TapdItem[]): Group[] {
  const groups = new Map<string, Group>()
  for (const item of items) {
    const key = `${item.workspaceId}|${item.iterationId ?? ''}`
    let g = groups.get(key)
    if (!g) {
      g = { key, workspaceName: item.workspaceName, iterationId: item.iterationId, iterationName: item.iterationName, items: [] }
      groups.set(key, g)
    }
    g.items.push(item)
  }
  return [...groups.values()]
}

export function RepoSelect({
  value,
  projects,
  onChange
}: {
  value: string | undefined
  projects: Project[]
  onChange(id: string): void
}) {
  return (
    <FilterSelect
      className="repo-select"
      value={value ?? ''}
      emptyLabel="未关联仓库"
      options={projects.filter((p) => p.available).map((p) => ({ value: p.id, label: p.name, keywords: p.repoPath }))}
      onChange={onChange}
    />
  )
}

function TaskTabs({ tab, onChange }: { tab: 'tapd' | 'local'; onChange(tab: 'tapd' | 'local'): void }) {
  return (
    <div className="task-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'tapd'} className={tab === 'tapd' ? 'on' : ''} onClick={() => onChange('tapd')}>
        TAPD任务
      </button>
      <button type="button" role="tab" aria-selected={tab === 'local'} className={tab === 'local' ? 'on' : ''} onClick={() => onChange('local')}>
        自建任务
      </button>
    </div>
  )
}

interface Props {
  status?: TapdStatus
  board: UseQueryResult<TapdBoard>
  projects: Project[]
  prefs?: Prefs
  /** 窄栏或盖层时，选中的单子独占工作区 */
  compact?: boolean
}

function BatchStatusDialog({ keys, onClose, onDone }: { keys: string[]; onClose(): void; onDone(failed: string[]): void }) {
  const qc = useQueryClient()
  const taskKey = useUi((s) => s.taskKey)
  const setTaskKey = useUi((s) => s.setTaskKey)
  const options = useQuery({
    queryKey: ['tapdTransitionOptions', keys],
    queryFn: () => unwrap(api.tapd.transitionOptions(keys))
  })
  const [label, setLabel] = useState<string | null>(null)
  const [remark, setRemark] = useState('')
  const [busy, setBusy] = useState(false)
  const choice = options.data?.find((item) => item.label === label)

  const submit = async () => {
    if (!label) return
    setBusy(true)
    try {
      const result = await unwrap(api.tapd.transitionBatch(keys, label, remark))
      for (const item of result.succeeded) {
        if (item.result.commentError) toast.failure('备注没有写上', item.result.commentError.message)
        await noteLinkedClose(qc, item.result)
      }
      if (result.failed.length === 0) toast.success(`已把 ${result.succeeded.length} 张改为「${result.label}」`)
      else toast.failure(`成功 ${result.succeeded.length} 张，失败 ${result.failed.length} 张`, result.failed.map((item) => item.message).join('\n'))
      await refreshTapdBoard(qc, false)
      const next = qc.getQueryData<TapdBoard>(qk.tapdBoard)
      if (taskKey && next && !next.items.some((item) => item.key === taskKey)) setTaskKey(null)
      else if (taskKey && result.succeeded.some((item) => item.key === taskKey)) await qc.invalidateQueries({ queryKey: qk.tapdDetail(taskKey) })
      onDone(result.failed.map((item) => item.key))
    } catch (error) {
      toast.error(error, '批量改状态失败')
      setBusy(false)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="modal form" onKeyDown={(event) => event.key === 'Escape' && !busy && onClose()}>
        <h2>批量改状态</h2>
        <p className="hint">已选 {keys.length} 张。只列出至少一张单现在能去的状态，到不了的会跳过。</p>
        {options.isPending && <p className="hint">正在读取可流转的状态…</p>}
        {options.isError && <p className="error-text">{options.error.message}</p>}
        {options.data && options.data.length === 0 && <p className="hint">这些单现在都不能在工作台里改状态。</p>}
        <div className="button-row wrap">
          {options.data?.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`btn btn-small${label === item.label ? ' btn-primary' : ''}`}
              disabled={busy}
              onClick={() => setLabel(item.label)}
            >
              {item.label} {item.targets.length}/{keys.length}
            </button>
          ))}
        </div>
        {choice && choice.targets.length < keys.length && (
          <p className="hint">有 {keys.length - choice.targets.length} 张不能改成「{choice.label}」，确认后会跳过。</p>
        )}
        {choice && choice.targets.some((t) => returnsOwnerToCreator(t.to, choice.label)) && (
          <p className="hint">处理人会改为各单的创建人。</p>
        )}
        <label>
          备注
          <textarea rows={3} value={remark} disabled={busy} placeholder="可选，会写到每张改成功的单上" onChange={(event) => setRemark(event.target.value)} />
        </label>
        <div className="button-row">
          <button className="btn btn-primary" disabled={busy || !choice} onClick={() => void submit()}>
            {busy ? '提交中…' : '确认修改'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  )
}

export function TasksPage({ status, board, projects, prefs, compact = false }: Props) {
  const qc = useQueryClient()
  const savePrefs = useSavePrefs()
  const taskKey = useUi((s) => s.taskKey)
  const setTaskKey = useUi((s) => s.setTaskKey)
  const openSettings = useUi((s) => s.openSettings)
  const [workspace, setWorkspace] = useState('all')
  const [kinds, setKinds] = useState<Set<TapdKind>>(new Set(KINDS))
  const [statusLabel, setStatusLabel] = useState('all')
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [refreshing, setRefreshing] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batchOpen, setBatchOpen] = useState(false)
  const tab = useUi((s) => s.taskTab)
  const setTab = useUi((s) => s.setTaskTab)

  const items = board.data?.items ?? []
  const statusLabels = useMemo(() => [...new Set(items.map((i) => i.statusLabel))].sort(), [items])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter(
      (i) =>
        (workspace === 'all' || i.workspaceId === workspace) &&
        kinds.has(i.kind) &&
        (statusLabel === 'all' || i.statusLabel === statusLabel) &&
        (!q || i.title.toLowerCase().includes(q) || i.id.includes(q))
    )
  }, [items, workspace, kinds, statusLabel, search])
  const groups = useMemo(() => groupItems(filtered), [filtered])
  const visibleKeys = filtered.map((item) => item.key)
  const allVisible = visibleKeys.length > 0 && visibleKeys.every((key) => selected.has(key))
  const toggleKey = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  const toggleVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const key of visibleKeys) {
        if (allVisible) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  if (tab === 'local') {
    return (
      <div className="page tasks-page">
        <div className="page-header">
          <h1>任务</h1>
          <TaskTabs tab={tab} onChange={setTab} />
        </div>
        <LocalTasks />
      </div>
    )
  }

  if (!status) {
    return (
      <div className="page tasks-page">
        <div className="page-header">
          <h1>任务</h1>
          <TaskTabs tab={tab} onChange={setTab} />
        </div>
        <p className="hint">读取 TAPD 配置…</p>
      </div>
    )
  }
  if (!status.hasToken) {
    return (
      <div className="page tasks-page">
        <div className="page-header">
          <h1>任务</h1>
          <TaskTabs tab={tab} onChange={setTab} />
        </div>
        <div className="empty">
          <p className="hint">还没有配置 TAPD 令牌。</p>
          <button className="btn btn-primary" onClick={() => openSettings()}>
            去设置
          </button>
        </div>
      </div>
    )
  }

  const refresh = async () => {
    setRefreshing(true)
    await refreshTapdBoard(qc, true)
    setRefreshing(false)
  }
  const toggleKind = (k: TapdKind) => {
    const next = new Set(kinds)
    if (next.has(k)) next.delete(k)
    else next.add(k)
    setKinds(next)
  }
  const toggleGroup = (key: string) => {
    const next = new Set(collapsed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setCollapsed(next)
  }

  return (
    <div className="page tasks-page">
      <div className="page-header">
        <h1>任务</h1>
        <TaskTabs tab={tab} onChange={setTab} />
        {board.data && <span className="badge">{board.data.user}</span>}
        <span className="spacer" />
        {board.data && <span className="hint">上次刷新 {clockTime(board.data.fetchedAt)}</span>}
        <button className="btn" disabled={refreshing || board.isFetching} onClick={refresh}>
          {refreshing || board.isFetching ? '刷新中…' : '刷新'}
        </button>
      </div>

      <div className="task-filters">
        <select value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
          <option value="all">全部项目</option>
          {board.data?.workspaces
            .filter((w) => w.enabled)
            .map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
        </select>
        <div className="segmented">
          {KINDS.map((k) => (
            <button key={k} className={kinds.has(k) ? 'on' : ''} onClick={() => toggleKind(k)}>
              {KIND_LABELS[k]} {items.filter((i) => i.kind === k).length}
            </button>
          ))}
        </div>
        <select value={statusLabel} onChange={(e) => setStatusLabel(e.target.value)}>
          <option value="all">全部状态</option>
          {statusLabels.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input className="task-search" placeholder="搜索标题 / 单号" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="task-check" title="全选当前列表">
          <input type="checkbox" checked={allVisible} disabled={visibleKeys.length === 0} onChange={toggleVisible} />
        </label>
      </div>
      {selected.size > 0 && (
        <div className="task-batch">
          <span>已选 {selected.size}</span>
          <button className="btn btn-small btn-primary" type="button" onClick={() => setBatchOpen(true)}>
            改状态
          </button>
          <button className="btn btn-small btn-ghost" type="button" onClick={() => setSelected(new Set())}>
            取消选择
          </button>
        </div>
      )}

      {board.data?.errors.map((e) => (
        <div key={e.workspaceId} className="error-text">
          {e.workspaceName}：{e.message}
        </div>
      ))}

      <div className={`tasks-layout${taskKey && !compact ? ' with-detail' : ''}`}>
        {!(compact && taskKey) && <div className="task-groups">
          {board.isPending && <p className="hint">从 TAPD 拉取中…</p>}
          {board.isError && (
            <p className="error-text">
              {board.error.message}{' '}
              <button className="btn btn-small" onClick={refresh}>
                重试
              </button>
            </p>
          )}
          {board.data && groups.length === 0 && <p className="hint">没有符合条件的单子。</p>}
          {groups.map((g) => {
            const open = !collapsed.has(g.key)
            return (
              <section key={g.key} className="task-group">
                <div className="task-group-head">
                  <button className="icon-btn" onClick={() => toggleGroup(g.key)}>
                    {open ? '▾' : '▸'}
                  </button>
                  <span className="task-group-title" onClick={() => toggleGroup(g.key)}>
                    {g.iterationId ? (g.iterationName ?? g.iterationId) : '未规划迭代'}
                  </span>
                  <span className="muted">
                    {g.workspaceName} · {g.items.length}
                  </span>
                  {g.iterationId && (
                    <label className="inline-field">
                      仓库
                      <RepoSelect
                        value={prefs?.tapd?.iterationRepos?.[g.iterationId]}
                        projects={projects}
                        onChange={(id) => savePrefs.mutate({ tapd: { iterationRepos: { [g.iterationId as string]: id } } })}
                      />
                    </label>
                  )}
                </div>
                {open &&
                  g.items.map((item) => (
                    <div
                      key={item.key}
                      className={`task-row${item.key === taskKey ? ' selected' : ''}`}
                      onClick={() => setTaskKey(item.key)}
                    >
                      <label className="task-check" onClick={(event) => event.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(item.key)} onChange={() => toggleKey(item.key)} />
                      </label>
                      <span className={`kind-badge ${item.kind}`}>{KIND_LABELS[item.kind]}</span>
                      <span className="task-title" title={item.title}>
                        {item.title}
                      </span>
                      <span className={`task-status st-${statusTone(item.statusLabel)}`}>{item.statusLabel}</span>
                      <span className="muted mono task-time" title={item.created ? `创建时间：${item.created}` : '创建时间未知'}>
                        {item.created?.slice(5, 16) || '—'}
                      </span>
                    </div>
                  ))}
              </section>
            )
          })}
        </div>}
        {taskKey && (
          <TaskDetail
            key={taskKey}
            itemKey={taskKey}
            projects={projects}
            prefs={prefs}
            onClose={() => setTaskKey(null)}
          />
        )}
      </div>
      {batchOpen && (
        <BatchStatusDialog
          keys={[...selected]}
          onClose={() => setBatchOpen(false)}
          onDone={(failed) => {
            setSelected(new Set(failed))
            setBatchOpen(false)
          }}
        />
      )}
    </div>
  )
}
