import { useEffect, useLayoutEffect, useRef } from 'react'
import { CLOUD_MULTICA_WEB_URL, DEFAULT_MULTICA_WEB_URL, normalizeMulticaWebUrl } from '../../../shared/multicaWeb'
import { api } from '../api'
import { useMulticaIssue, useMulticaPageUrl, usePrefs, useRegistry } from '../queries'
import { useUi } from '../stores/ui'
import { IssuePanel } from './IssuePanel'

function panelAction(status?: string): '审查' | '回填' | null {
  if (status === 'in_review') return '审查'
  if (status === 'done') return '回填'
  return null
}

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

export function MulticaWebPage() {
  const prefs = usePrefs()
  const configured = normalizeMulticaWebUrl(prefs.data?.multica?.webUrl)
  const local = localWebUrl(configured)
  const url = useUi((s) => s.multicaUrl) || configured
  const nav = useUi((s) => s.multicaNav)
  const openMultica = useUi((s) => s.openMultica)
  const closeWorkspace = useUi((s) => s.closeWorkspace)
  const cloud = url.startsWith('https://multica.ai') || url.startsWith('https://www.multica.ai')
  const issueId = useUi((s) => s.issueId)
  const dismissed = useUi((s) => s.dismissedIssueId) === issueId
  const dismissIssuePanel = useUi((s) => s.dismissIssuePanel)
  const showIssuePanel = useUi((s) => s.showIssuePanel)
  const pageUrl = useMulticaPageUrl()
  const detail = useMulticaIssue(issueId, pageUrl)
  const action = panelAction(detail.data?.issue.status)
  const showPanel = Boolean(issueId && action && !dismissed)
  const projects = useRegistry().data?.projects ?? []
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let alive = true
    const publish = () => {
      if (!alive) return
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) return
      void api.multicaView.bounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
    }
    void api.multicaView.show(url).then(() => {
      publish()
      requestAnimationFrame(publish)
    })
    const observer = new ResizeObserver(publish)
    observer.observe(el)
    window.addEventListener('resize', publish)
    return () => {
      alive = false
      observer.disconnect()
      window.removeEventListener('resize', publish)
      void api.multicaView.hide()
    }
  }, [url, nav])

  useLayoutEffect(() => {
    const covered = () => Boolean(document.querySelector('.modal-mask, .settings-layer'))
    const apply = () => void api.multicaView.cover(covered())
    apply()
    const masks = new MutationObserver(apply)
    masks.observe(document.body, { childList: true, subtree: true })
    return () => masks.disconnect()
  }, [])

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
        {issueId && action && dismissed && (
          <button className="btn btn-small btn-ghost" type="button" onClick={showIssuePanel}>
            {action}
          </button>
        )}
        <button className="btn btn-small btn-ghost" type="button" onClick={() => closeWorkspace()}>
          关闭
        </button>
      </div>
      <div className="multica-web-body">
        <div className="multica-web-host" ref={host} />
        {showPanel && issueId && (
          <IssuePanel key={issueId} issueId={issueId} projects={projects} onClose={dismissIssuePanel} />
        )}
      </div>
    </div>
  )
}
