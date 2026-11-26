import { useEffect, useRef } from 'react'
import { CLOUD_MULTICA_WEB_URL, DEFAULT_MULTICA_WEB_URL, normalizeMulticaWebUrl } from '../../../shared/multicaWeb'
import { WORKSPACE_LABELS } from '../../../shared/workspaceNav'
import { api } from '../api'
import { useMulticaIssue, useMulticaPageUrl, usePrefs, useRegistry } from '../queries'
import { useUi } from '../stores/ui'
import { IssuePanel } from './IssuePanel'

/** 这些层画在工作台页面里。独立页面永远压在最上面，所以重叠时把独立页面让开。 */
const ABOVE_PANEL = '.modal-mask, .settings-layer, .sticky-panel, .assistant-panel, .toast, .log-panel.dock-maximized.open, .ai-terminal-pop, .dropdown'

interface ViewBox {
  x: number
  y: number
  width: number
  height: number
}

function overlaps(box: ViewBox, rect: DOMRect): boolean {
  return box.x < rect.right && box.x + box.width > rect.left && box.y < rect.bottom && box.y + box.height > rect.top
}

/** 从面板范围里挖掉浮层。浮层盖住大半时返回 null，调用方整页藏起。 */
function yieldToOverlays(host: DOMRect): ViewBox | null {
  let box: ViewBox = { x: host.left, y: host.top, width: host.width, height: host.height }
  const floor = host.width * host.height * 0.45
  for (const node of document.querySelectorAll(ABOVE_PANEL)) {
    const rect = node.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1 || !overlaps(box, rect)) continue
    const right = box.x + box.width
    const bottom = box.y + box.height
    const candidates: ViewBox[] = [
      { x: box.x, y: box.y, width: Math.max(0, rect.left - box.x), height: box.height },
      { x: rect.right, y: box.y, width: Math.max(0, right - rect.right), height: box.height },
      { x: box.x, y: box.y, width: box.width, height: Math.max(0, rect.top - box.y) },
      { x: box.x, y: rect.bottom, width: box.width, height: Math.max(0, bottom - rect.bottom) }
    ]
    const best = candidates.reduce((left, rightBox) => (left.width * left.height >= rightBox.width * rightBox.height ? left : rightBox))
    if (best.width * best.height < floor) return null
    box = best
  }
  if (box.width < 1 || box.height < 1) return null
  return box
}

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
  const closeMultica = useUi((s) => s.closeMultica)
  const underWorkspace = useUi((s) => s.workspace)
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
    const place = () => {
      if (!alive) return
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) return
      const next = yieldToOverlays(rect)
      if (!next) {
        void api.multicaView.cover(true)
        return
      }
      void api.multicaView.bounds(next)
      void api.multicaView.cover(false)
    }
    void api.multicaView.show(url).then(() => {
      place()
      requestAnimationFrame(place)
    })
    const observer = new ResizeObserver(place)
    observer.observe(el)
    const layers = new MutationObserver((records) => {
      const moved = records.some((record) => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement
        if (target?.closest(ABOVE_PANEL)) return true
        const nodes = [...record.addedNodes, ...record.removedNodes]
        return nodes.some((node) => node instanceof Element && (node.matches(ABOVE_PANEL) || node.querySelector(ABOVE_PANEL)))
      })
      if (moved) place()
    })
    layers.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] })
    window.addEventListener('resize', place)
    return () => {
      alive = false
      observer.disconnect()
      layers.disconnect()
      window.removeEventListener('resize', place)
      void api.multicaView.hide()
    }
  }, [url, nav])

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
        {underWorkspace && underWorkspace !== 'multica' && (
          <button className="btn btn-small" type="button" onClick={() => closeMultica()}>
            返回{WORKSPACE_LABELS[underWorkspace]}
          </button>
        )}
        <button className="btn btn-small btn-ghost" type="button" onClick={() => closeMultica()}>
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
