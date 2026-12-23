import type { Prefs, Project, TapdItem } from '../../../shared/types'
import { statusTone } from '../format'
import { useTapdBoard, useTapdStatus } from '../queries'
import { useUi } from '../stores/ui'
import { CollapsibleCard } from './CollapsibleCard'
import { KIND_LABELS } from './TasksPage'

function matchProject(item: TapdItem, projectId: string, prefs?: Prefs): boolean {
  const itemRepo = prefs?.tapd?.itemRepos?.[item.key]
  if (itemRepo) return itemRepo === projectId
  const iterRepo = item.iterationId ? prefs?.tapd?.iterationRepos?.[item.iterationId] : undefined
  return iterRepo === projectId
}

export function RepoTapdCard({ project, prefs }: { project: Project; prefs?: Prefs }) {
  const tapdStatus = useTapdStatus()
  const configured = Boolean(tapdStatus.data?.hasToken)
  const board = useTapdBoard(configured)

  const items = (board.data?.items ?? [])
    .filter((item) => matchProject(item, project.id, prefs))
    .sort((a, b) => b.modified.localeCompare(a.modified))

  const openTask = (key: string) => {
    const ui = useUi.getState()
    ui.openWorkspace('tasks')
    ui.setTaskKey(key)
  }

  const body = () => {
    if (tapdStatus.isPending) return <p className="hint">检查 TAPD 状态…</p>
    if (!configured) {
      return (
        <p className="hint">
          尚未配置 TAPD 令牌。
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => useUi.getState().openSettings({ group: 'integrations' })}
          >
            去配置
          </button>
        </p>
      )
    }
    if (board.isPending) return <p className="hint">从 TAPD 读取中…</p>
    if (board.isError) return <p className="muted">TAPD 读取失败：{board.error.message}</p>
    if (items.length === 0) {
      return (
        <p className="hint">
          没有关联到此仓库的未完成 TAPD 单。
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => useUi.getState().openWorkspace('tasks')}
          >
            去关联
          </button>
        </p>
      )
    }
    return (
      <div className="repo-tapd-list">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            className="repo-tapd-row"
            title={`${KIND_LABELS[item.kind]} · ${item.statusLabel}\n${item.title}`}
            onClick={() => openTask(item.key)}
          >
            <span className={`repo-tapd-kind kind-${item.kind}`}>{KIND_LABELS[item.kind]}</span>
            <span className="repo-tapd-title ellipsis">{item.title}</span>
            <span className={`repo-tapd-status status-tone-${statusTone(item.statusLabel)}`}>{item.statusLabel}</span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <CollapsibleCard
      storageKey="insp-tapd"
      title="TAPD 任务"
      badges={items.length > 0 ? <span className="badge">{items.length}</span> : undefined}
    >
      {body()}
    </CollapsibleCard>
  )
}