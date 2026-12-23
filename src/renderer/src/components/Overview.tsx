import { useState } from 'react'
import { attentionRows, partitionAttentionRows } from '../../../core/attention'
import type { StatusMap } from '../../../shared/ipc'
import type { CnbSummaryItem, Project, TapdItem } from '../../../shared/types'
import { CnbBadge } from './CnbCard'
import { healthOf, relativeTime, statusTone, TYPE_LABELS } from '../format'
import { useQueryClient } from '@tanstack/react-query'
import { qk, useFetchAll, useMulticaPageUrl, useMulticaWebIssues, useOpenMulticaIssue } from '../queries'
import { recentWorkKey } from '../../../shared/recentWork'
import { openRecentWork, recentWorkLabel, RECENT_GROUP_LABELS } from '../recentWork'
import { useAttentionIgnore } from '../stores/attention'
import { useRecentWork } from '../stores/recentWork'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { IconAlert, IconBranch, IconFolder, IconRefresh } from './Icons'
import { StatusDot } from './StatusDot'

interface Props {
  projects: Project[]
  status?: StatusMap
  builds?: CnbSummaryItem[]
  tasks?: TapdItem[]
  loading: boolean
}

const ATTENTION_PREVIEW_COUNT = 6

export function Overview({ projects, status, builds, tasks, loading }: Props) {
  const qc = useQueryClient()
  const fetchAll = useFetchAll(projects)
  const [expanded, setExpanded] = useState(false)
  const [showIgnored, setShowIgnored] = useState(false)
  const [projectQuery, setProjectQuery] = useState('')
  const [projectFilter, setProjectFilter] = useState('all')
  const focusProject = useUi((s) => s.focusProject)
  const openWorkspace = useUi((s) => s.openWorkspace)
  const setTaskKey = useUi((s) => s.setTaskKey)
  const ignoredIds = useAttentionIgnore((s) => s.ignoredIds)
  const ignoreAttention = useAttentionIgnore((s) => s.ignore)
  const restoreAttention = useAttentionIgnore((s) => s.restore)
  const restoreAllAttention = useAttentionIgnore((s) => s.restoreAll)
  const openIssue = useOpenMulticaIssue()
  const pageUrl = useMulticaPageUrl()
  const issues = useMulticaWebIssues(pageUrl)
  const byProject = new Map(builds?.map((item) => [item.projectId, item]))
  const dirtyCount = projects.filter((p) => {
    const repo = status?.[p.id]
    return !!repo?.ok && repo.data.changes > 0
  }).length
  const behindCount = projects.filter((p) => {
    const repo = status?.[p.id]
    return !!repo?.ok && repo.data.behind > 0
  }).length
  const failedCount = projects.filter((p) => byProject.get(p.id)?.latest?.status === 'error').length
  const toggleFilter = (next: 'all' | 'dirty' | 'behind' | 'failed') => {
    setProjectFilter((prev) => (prev === next ? 'all' : next))
  }
  const visibleProjects = projects.filter((project) => {
    if (!project.name.toLowerCase().includes(projectQuery.trim().toLowerCase())) return false
    const repo = status?.[project.id]
    switch (projectFilter) {
      case 'dirty': return !!repo?.ok && repo.data.changes > 0
      case 'behind': return !!repo?.ok && repo.data.behind > 0
      case 'failed': return byProject.get(project.id)?.latest?.status === 'error'
      default: return true
    }
  })
  const names = new Map(projects.map((project) => [project.id, project.name]))
  const recent = useRecentWork((s) => s.items).filter((item) => item.kind !== 'project' || names.has(item.id)).slice(0, 6)
  const rows = attentionRows({
    repos: projects.flatMap((project) => {
      const row = status?.[project.id]
      if (!row?.ok) return []
      return [{ id: project.id, name: project.name, branch: row.data.branch, changes: row.data.changes, behind: row.data.behind }]
    }),
    tasks: (tasks ?? []).filter((item) => statusTone(item.statusLabel) !== 'done').map((item) => ({ key: item.key, title: item.title, statusLabel: item.statusLabel })),
    issues: (issues.data ?? []).map((item) => ({ identifier: item.identifier, title: item.title, status: item.status })),
    builds: (builds ?? []).flatMap((item) => {
      if (!item.latest) return []
      return [{ projectId: item.projectId, name: names.get(item.projectId) ?? item.slug, status: item.latest.status, title: item.latest.title }]
    })
  })
  const { active: activeRows, ignored: ignoredRows } = partitionAttentionRows(rows, ignoredIds)

  const openRow = (row: (typeof rows)[number]) => {
    if (row.issue) {
      openIssue(row.issue)
      return
    }
    if (row.taskKey) {
      openWorkspace('tasks')
      setTaskKey(row.taskKey)
      return
    }
    if (row.projectId) focusProject(row.projectId)
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>总览</h1>
        <span className="hint tnum">
          {projects.length} 个项目{loading ? ' · 正在刷新状态…' : ''}
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small"
          disabled={fetchAll.isPending}
          onClick={() => fetchAll.mutate()}
        >
          {fetchAll.isPending ? 'Fetch 中…' : 'Fetch 全部'}
        </button>
        <button
          type="button"
          className="btn btn-small btn-ghost"
          onClick={() => {
            void qc.invalidateQueries({ queryKey: qk.registry })
            void qc.invalidateQueries({ queryKey: qk.status })
          }}
        >
          刷新
        </button>
      </div>
      <div className="kpi-strip">
        <button
          type="button"
          className={`kpi-card${projectFilter === 'all' ? ' active' : ''}`}
          onClick={() => setProjectFilter('all')}
        >
          <div>
            <div className="kpi-label">纳管项目</div>
            <div className="kpi-val tnum">{projects.length}</div>
          </div>
          <span className="kpi-icon"><IconFolder size={16} /></span>
        </button>
        <button
          type="button"
          className={`kpi-card${projectFilter === 'dirty' ? ' active' : ''}`}
          onClick={() => toggleFilter('dirty')}
        >
          <div>
            <div className="kpi-label">未提交改动</div>
            <div className={`kpi-val tnum${dirtyCount > 0 ? ' warn-text' : ''}`}>{dirtyCount}</div>
          </div>
          <span className="kpi-icon"><IconBranch size={16} /></span>
        </button>
        <button
          type="button"
          className={`kpi-card${projectFilter === 'behind' ? ' active' : ''}`}
          onClick={() => toggleFilter('behind')}
        >
          <div>
            <div className="kpi-label">落后远程</div>
            <div className={`kpi-val tnum${behindCount > 0 ? ' warn-text' : ''}`}>{behindCount}</div>
          </div>
          <span className="kpi-icon"><IconRefresh size={16} /></span>
        </button>
        <button
          type="button"
          className={`kpi-card${projectFilter === 'failed' ? ' active' : ''}`}
          onClick={() => toggleFilter('failed')}
        >
          <div>
            <div className="kpi-label">构建失败</div>
            <div className={`kpi-val tnum${failedCount > 0 ? ' error-text' : ''}`}>{failedCount}</div>
          </div>
          <span className="kpi-icon"><IconAlert size={16} /></span>
        </button>
      </div>
      <div className="overview-work">
        <section className="card attention">
          <div className="card-head-inline">
            <h2>要处理</h2>
            <div className="attention-head-meta">
              {activeRows.length > 0 && <span className="hint tnum">{activeRows.length} 项</span>}
              {ignoredRows.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-small btn-ghost attention-ignored-toggle${showIgnored ? ' active' : ''}`}
                  aria-expanded={showIgnored}
                  onClick={() => setShowIgnored((prev) => !prev)}
                >
                  已忽略 {ignoredRows.length}
                </button>
              )}
            </div>
          </div>
          {activeRows.length === 0 ? (
            <p className="hint">
              {ignoredRows.length > 0 ? '当前待处理已全部忽略。' : '现在没有要动手的事。'}
            </p>
          ) : (
            (expanded ? activeRows : activeRows.slice(0, ATTENTION_PREVIEW_COUNT)).map((row) => (
              <div key={row.id} className="attention-item">
                <button className="attention-row" type="button" onClick={() => openRow(row)}>
                  <span className="attention-label">{row.label}</span>
                  <span className="ellipsis" title={row.title}>{row.title}</span>
                </button>
                <button
                  type="button"
                  className="attention-action"
                  title="忽略此项，可在「已忽略」中恢复"
                  aria-label={`忽略：${row.title}`}
                  onClick={() => ignoreAttention(row.id)}
                >
                  忽略
                </button>
              </div>
            ))
          )}
          {activeRows.length > ATTENTION_PREVIEW_COUNT && (
            <button type="button" className="btn btn-small btn-ghost attention-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? '收起' : `查看全部 ${activeRows.length} 项`}
            </button>
          )}
          {showIgnored && ignoredRows.length > 0 && (
            <div className="attention-ignored">
              <div className="attention-ignored-head">
                <span className="hint tnum">已忽略（{ignoredRows.length}）</span>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => {
                    restoreAllAttention()
                    setShowIgnored(false)
                  }}
                >
                  全部恢复
                </button>
              </div>
              {ignoredRows.map((row) => (
                <div key={row.id} className="attention-item attention-item-ignored">
                  <button className="attention-row" type="button" onClick={() => openRow(row)}>
                    <span className="attention-label">{row.label}</span>
                    <span className="ellipsis" title={row.title}>{row.title}</span>
                  </button>
                  <button
                    type="button"
                    className="attention-action"
                    title="恢复到要处理列表"
                    aria-label={`恢复：${row.title}`}
                    onClick={() => {
                      restoreAttention(row.id)
                      if (ignoredRows.length <= 1) setShowIgnored(false)
                    }}
                  >
                    恢复
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="card attention">
          <div className="card-head-inline">
            <h2>继续工作</h2>
            {recent.length > 0 && <span className="hint tnum">最近 {recent.length} 条</span>}
          </div>
          {recent.length === 0 ? (
            <p className="hint">还没有最近打开的记录。</p>
          ) : (
            recent.map((item) => (
              <button key={recentWorkKey(item)} type="button" className="attention-row" onClick={() => openRecentWork(item)}>
                <span className="attention-label">{RECENT_GROUP_LABELS[item.kind]}</span>
                <span className="ellipsis" title={recentWorkLabel(item)}>{recentWorkLabel(item)}</span>
                {item.kind === 'multica' && (
                  <span className="muted mono ellipsis">{item.title ? `${item.id} · ` : ''}{new URL(item.url).host}</span>
                )}
              </button>
            ))
          )}
        </section>
      </div>
      <div className="overview-table-bar">
        <h2 className="section-label">全部项目</h2>
        <div className="overview-filters">
          <input type="search" aria-label="搜索项目名" placeholder="搜索项目名" value={projectQuery} onChange={(event) => setProjectQuery(event.target.value)} />
          <select aria-label="项目状态筛选" value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
            <option value="all">全部状态</option>
            <option value="dirty">有改动</option>
            <option value="behind">落后远程</option>
            <option value="failed">构建失败</option>
          </select>
          <span className="hint tnum">{visibleProjects.length} / {projects.length} 个项目</span>
        </div>
      </div>
      <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th />
            <th>项目</th>
            <th>类型</th>
            <th>分支</th>
            <th className="num">改动</th>
            <th className="num">↑ / ↓</th>
            <th>最近提交</th>
            <th>构建</th>
          </tr>
        </thead>
        <tbody>
          {visibleProjects.length === 0 && (
            <tr><td colSpan={8} className="hint">{loading ? '正在刷新状态…' : '没有符合条件的项目。'}</td></tr>
          )}
          {visibleProjects.map((p) => {
            const r = status?.[p.id]
            return (
              <tr key={p.id} onClick={() => focusProject(p.id)}>
                <td>
                  <StatusDot health={healthOf(p, r)} />
                </td>
                <td><button className="btn btn-ghost overview-project-name" type="button" onClick={(event) => {
                  event.stopPropagation()
                  focusProject(p.id)
                }}>{p.name}</button></td>
                <td>{TYPE_LABELS[p.type]}</td>
                {!p.available ? (
                  <td colSpan={4} className="muted">
                    {p.unavailableReason}
                  </td>
                ) : !r ? (
                  <td colSpan={4} className="muted">
                    …
                  </td>
                ) : !r.ok ? (
                  <td colSpan={4} className="error-text" title={r.error.detail}>
                    {r.error.message}
                  </td>
                ) : (
                  <>
                    <td className="mono branch" title={r.data.branch ? `${r.data.branch}（点右侧图标复制）` : undefined}>
                      <span>{r.data.branch ?? '(detached)'}</span>
                      {r.data.branch && (
                        <button
                          type="button"
                          className="icon-btn branch-copy-inline"
                          title={`复制分支名：${r.data.branch}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            void navigator.clipboard.writeText(r.data.branch!).then(
                              () => toast.success('已复制分支名', r.data.branch!),
                              (err) => toast.error(err, '复制失败')
                            )
                          }}
                        >
                          ⧉
                        </button>
                      )}
                    </td>
                    <td className={`num${r.data.changes ? ' warn-text' : ''}`}>{r.data.changes || '-'}</td>
                    <td className="num mono">
                      {r.data.upstream ? (
                        <>
                          {r.data.ahead} / <span className={r.data.behind ? 'error-text' : ''}>{r.data.behind}</span>
                        </>
                      ) : (
                        <span className="muted">无上游</span>
                      )}
                    </td>
                    <td className="ellipsis" title={r.data.lastCommit?.subject}>
                      {r.data.lastCommit ? (
                        <>
                          <span className="muted">{relativeTime(r.data.lastCommit.timestamp)}</span>{' '}
                          {r.data.lastCommit.subject}
                        </>
                      ) : (
                        <span className="muted">暂无提交</span>
                      )}
                    </td>
                  </>
                )}
                <td>
                  {builds ? <CnbBadge item={byProject.get(p.id)} /> : <span className="muted">—</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </div>
  )
}
