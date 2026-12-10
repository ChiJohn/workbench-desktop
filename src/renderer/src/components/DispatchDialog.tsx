import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DEFAULT_MULTICA_WEB_URL } from '../../../shared/multicaWeb'
import type { MulticaLocalCatalog, Prefs, TapdItem } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, refreshMultica, useMulticaWebIssues, useOpenMulticaIssue } from '../queries'
import { toast } from '../stores/toast'
import { FilterSelect } from './FilterSelect'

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
  const issues = useMulticaWebIssues(DEFAULT_MULTICA_WEB_URL)
  const existing = (issues.data ?? []).filter((issue) => issue.status !== 'done' && issue.status !== 'cancelled' && !issue.tapdKey)
  const align = useQuery({ queryKey: qk.align(item.key), queryFn: () => unwrap(api.align.list(item.key)) })
  const designs = align.data?.designs ?? []
  const apis = align.data?.apis ?? []
  const designCount = designs.filter((d) => !skipDesigns.includes(d.url)).length
  const apiCount = apis.filter((a) => !skipApis.includes(a.target)).length

  const toggle = (id: string, include: boolean, skipped: string[], setSkipped: (next: string[]) => void) => {
    setSkipped(include ? skipped.filter((x) => x !== id) : [...skipped, id])
  }

  const submit = async () => {
    setBusy(true)
    try {
      const r = await unwrap(
        api.multica.dispatch({
          tapdKey: item.key,
          title: title.trim(),
          description,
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
            onChange={setIssueId}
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
                onChange={setProjectId}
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
          <button autoFocus className="btn btn-primary" disabled={busy || align.isPending || (!issueId && !title.trim())} onClick={submit}>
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
