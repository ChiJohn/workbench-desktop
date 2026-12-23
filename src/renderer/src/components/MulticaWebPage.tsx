import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CLOUD_MULTICA_WEB_URL, DEFAULT_MULTICA_WEB_URL, normalizeMulticaWebUrl } from '../../../shared/multicaWeb'
import { api, unwrap } from '../api'
import { qk, refreshMultica, useMulticaIssue, useMulticaPageUrl, usePrefs, useRegistry } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { useEmbeddedView } from './useEmbeddedView'
import { WorkspaceFullscreenButton } from './WorkspaceFullscreenButton'

function localWebUrl(configured?: string | null): string {
  const home = normalizeMulticaWebUrl(configured)
  const host = new URL(home).hostname
  return host === 'localhost' || host === '127.0.0.1' ? home : DEFAULT_MULTICA_WEB_URL
}

function sameOrigin(url: string, base: string): boolean {
  try {
    return new URL(url).origin === new URL(base).origin
  } catch {
    return false
  }
}

export function MulticaWebPage({ active = true }: { active?: boolean }) {
  const qc = useQueryClient()
  const prefs = usePrefs()
  const configured = normalizeMulticaWebUrl(prefs.data?.multica?.webUrl)
  const local = localWebUrl(configured)
  const url = useUi((s) => s.multicaUrl) || configured
  const nav = useUi((s) => s.multicaNav)
  const openMultica = useUi((s) => s.openMultica)
  const closeMultica = useUi((s) => s.closeMultica)
  const cloud = url.startsWith('https://multica.ai') || url.startsWith('https://www.multica.ai')
  const issueId = useUi((s) => s.issueId)
  const pageUrl = useMulticaPageUrl()
  const detail = useMulticaIssue(issueId, pageUrl)
  const projects = useRegistry().data?.projects ?? []
  const host = useEmbeddedView(url, api.multicaView, nav, active)

  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectText, setRejectText] = useState('')
  const [busy, setBusy] = useState(false)

  const issue = detail.data?.issue
  const card = detail.data?.card
  const repo = issue ? projects.find((p) => p.id === issue.repoId && p.available) : undefined
  const isReview = issue?.status === 'in_review'
  const isDone = issue?.status === 'done'

  const openRepoChanges = () => {
    if (!repo) return
    const st = useUi.getState()
    st.focusProject(repo.id)
    st.setContextTab('changes')
    st.openAllChanges(repo.id)
  }

  const submitReject = async () => {
    if (!issue || !rejectText.trim()) return
    setBusy(true)
    try {
      await unwrap(api.multica.comment(issue.id, rejectText.trim(), pageUrl))
      toast.success('已打回', issue.assigneeType === 'agent' ? `已 @${issue.assigneeName}` : undefined)
      setRejectText('')
      setRejectOpen(false)
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.multicaIssue(issue.id) }),
        refreshMultica(qc, false)
      ])
    } catch (e) {
      toast.error(e, '打回失败')
    }
    setBusy(false)
  }

  const approveWithoutCommit = async () => {
    if (!issue || busy) return
    setBusy(true)
    try {
      const r = await unwrap(api.multica.complete(issue.id, null, pageUrl))
      toast.success(r.commit ? `已提交 ${r.commit} 并标为完成` : '已标为完成', r.card ?? undefined)
      if (r.card && repo) useUi.getState().offerDeposit({ task: r.card, title: issue.title, project: repo.name })
      if (r.warning) toast.failure(r.warning)
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.multicaIssue(issue.id) }),
        refreshMultica(qc, false)
      ])
    } catch (e) {
      toast.error(e, '标记完成失败')
    }
    setBusy(false)
  }

  const backfill = async () => {
    if (!issue || busy) return
    setBusy(true)
    try {
      const rel = await unwrap(api.multica.backfill(issue.id, pageUrl))
      toast.success('任务卡已回填', rel)
      await qc.invalidateQueries({ queryKey: qk.multicaIssue(issue.id) })
    } catch (e) {
      toast.error(e, '回填失败')
    }
    setBusy(false)
  }

  const openCard = async () => {
    if (!card) return
    try {
      await unwrap(api.tapd.openCard(card))
    } catch (e) {
      toast.error(e, '打开任务卡失败')
    }
  }

  return (
    <div className="page multica-web-page">
      <div className="multica-web-bar">
        <button type="button" className={sameOrigin(url, local) ? 'btn btn-small' : 'btn btn-small btn-ghost'} onClick={() => openMultica(local)}>
          本地
        </button>
        <button type="button" className={cloud ? 'btn btn-small' : 'btn btn-small btn-ghost'} onClick={() => openMultica(CLOUD_MULTICA_WEB_URL)}>
          云端
        </button>
        <span className="muted mono multica-web-url" title={url}>
          {url}
        </span>

        {issue && (isReview || isDone) && (
          <div className="multica-review-actions">
            {issue.identifier && <span className="mono hint">{issue.identifier}</span>}
            {repo && (
              <button type="button" className="btn btn-small" onClick={openRepoChanges}>
                查看改动
              </button>
            )}
            {isReview && (
              <>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => setRejectOpen((v) => !v)}>
                  打回
                </button>
                <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void approveWithoutCommit()}>
                  {busy ? '处理中…' : '通过完成'}
                </button>
              </>
            )}
            {card ? (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => void openCard()} title={card}>
                打开任务卡
              </button>
            ) : (
              isDone && repo && (
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void backfill()}>
                  {busy ? '回填中…' : '回填任务卡'}
                </button>
              )
            )}
          </div>
        )}

        <WorkspaceFullscreenButton />
        <button className="btn btn-small btn-ghost" type="button" onClick={() => closeMultica()}>
          关闭
        </button>
      </div>

      {rejectOpen && issue && (
        <div className="multica-reject-bar">
          <input
            type="text"
            autoFocus
            value={rejectText}
            onChange={(e) => setRejectText(e.target.value)}
            placeholder={`填写打回意见（将 @${issue.assigneeName ?? '负责人'}）…`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void submitReject()
              if (e.key === 'Escape') setRejectOpen(false)
            }}
          />
          <button type="button" className="btn btn-small btn-primary" disabled={busy || !rejectText.trim()} onClick={() => void submitReject()}>
            发送打回
          </button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setRejectOpen(false)}>
            取消
          </button>
        </div>
      )}

      <div className="multica-web-body">
        <div className="multica-web-host" ref={host} />
      </div>
    </div>
  )
}