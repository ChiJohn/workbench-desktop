import { useMemo, useState } from 'react'
import { matchesCommandQuery } from '../../../core/command/commandQuery'
import { apifoxApiFromUrl, apifoxIssueComment, COMPANY_APIFOX_WEB_URL, type ApifoxApiRef } from '../../../shared/apifoxWeb'
import { api, unwrap } from '../api'
import { useMulticaPageUrl, useMulticaWebIssues } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { useEmbeddedView } from './useEmbeddedView'

export function ApifoxWebPage({ active = true }: { active?: boolean }) {
  const url = useUi((s) => s.apifoxUrl) || COMPANY_APIFOX_WEB_URL
  const nav = useUi((s) => s.apifoxNav)
  const pageUrl = useUi((s) => s.apifoxPageUrl)
  const title = useUi((s) => s.apifoxTitle)
  const seen = useUi((s) => s.apifoxApi)
  const closeApifox = useUi((s) => s.closeApifox)
  const host = useEmbeddedView(url, api.apifoxView, nav, active)
  const apiRef = seen ?? apifoxApiFromUrl(pageUrl)
  const [picking, setPicking] = useState(false)
  const label = apiRef ? [apiRef.method, apiRef.path].filter(Boolean).join(' ') || apiRef.name || title || `api-${apiRef.apiId}` : pageUrl || url

  return (
    <div className="page multica-web-page">
      <div className="multica-web-bar">
        <span className="muted">接口</span>
        <span className="muted mono multica-web-url" title={apiRef?.name || pageUrl || url}>
          {label}
        </span>
        <button
          className="btn btn-small"
          type="button"
          disabled={!apiRef}
          title={apiRef ? '把这个接口加到一条 Multica 任务' : '先打开一条接口文档'}
          onClick={() => setPicking((open) => !open)}
        >
          {picking ? '收起' : '加到任务'}
        </button>
        <button className="btn btn-small btn-ghost" type="button" onClick={() => closeApifox()}>
          关闭
        </button>
      </div>
      <div className="multica-web-body">
        <div className="multica-web-host" ref={host} />
        {picking && apiRef && <ApifoxTaskPicker apiRef={apiRef} title={title} onDone={() => setPicking(false)} />}
      </div>
    </div>
  )
}

function ApifoxTaskPicker({ apiRef, title, onDone }: { apiRef: ApifoxApiRef; title: string; onDone(): void }) {
  const pageUrl = useMulticaPageUrl()
  const issues = useMulticaWebIssues(pageUrl)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const rows = useMemo(() => {
    const list = issues.data ?? []
    return list
      .filter((issue) => matchesCommandQuery(`${issue.identifier} ${issue.title}`, query))
      .slice(0, 40)
  }, [issues.data, query])

  const add = async (identifier: string) => {
    if (!apiRef || busy) return
    setBusy(identifier)
    try {
      await unwrap(api.multica.comment(identifier, apifoxIssueComment(apiRef, title), pageUrl))
      toast.success(`已加到 ${identifier}`)
      onDone()
    } catch (error) {
      toast.error(error, '没有加到任务')
    }
    setBusy(null)
  }

  return (
    <aside className="apifox-picker">
      <h2>加到 Multica 任务</h2>
      <p className="hint">写一条评论，带上这条接口的方法和路径。任务来自当前 Multica 页面。</p>
      <input className="mono" autoFocus placeholder="编号或标题，例如 297" value={query} onChange={(event) => setQuery(event.target.value)} />
      {issues.isPending && <p className="hint">正在读取任务…</p>}
      {issues.isError && <p className="error-text">{issues.error.message}</p>}
      <div className="apifox-picker-list">
        {rows.map((issue) => (
          <button key={issue.identifier} className="apifox-picker-item" type="button" disabled={busy !== null} onClick={() => void add(issue.identifier)}>
            <span className="mono">{issue.identifier}</span>
            <span>{issue.title}</span>
          </button>
        ))}
      </div>
      {!issues.isPending && rows.length === 0 && <p className="hint">没有匹配的任务</p>}
    </aside>
  )
}
