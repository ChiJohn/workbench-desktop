import { useEffect, useRef } from 'react'

/** 这些层画在工作台页面里。独立页面永远压在最上面，所以重叠时把独立页面让开。助手和便利贴用自己的小窗口，不在这里。 */
const LAUNCH_OPTIONS = '.shell-launch-options'
const ABOVE_PANEL = `.modal-mask, .settings-layer, .toast, .log-panel.dock-maximized.open, .ai-terminal-pop, .dropdown, .orca-more-menu, .orca-add-menu, .orca-git-more-menu, .orca-wt-menu, ${LAUNCH_OPTIONS}[open] .shell-launch-menu`

interface ViewBox {
  x: number
  y: number
  width: number
  height: number
}

interface EmbeddedView {
  show(url: string): Promise<unknown>
  bounds(rect: ViewBox): Promise<unknown>
  hide(): Promise<unknown>
  cover(covered: boolean): Promise<unknown>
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

function placeHost(el: HTMLDivElement, view: EmbeddedView): void {
  const rect = el.getBoundingClientRect()
  const next = rect.width >= 1 && rect.height >= 1 ? yieldToOverlays(rect) : null
  if (!next) {
    void view.cover(true)
    return
  }
  void view.bounds(next)
  void view.cover(false)
}

/** 把一块原生页面铺到 host 上，切到后台或浮层盖住时让开但不重新加载。 */
export function useEmbeddedView(url: string, view: EmbeddedView, refreshKey = 0, active = true) {
  const host = useRef<HTMLDivElement>(null)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    void view.show(url).then(() => {
      if (activeRef.current && host.current) placeHost(host.current, view)
    })
  }, [url, refreshKey, view])

  useEffect(() => {
    const el = host.current
    if (!el || !active) {
      void view.cover(true)
      return
    }
    let alive = true
    const place = () => {
      if (!alive || !activeRef.current) return
      placeHost(el, view)
    }
    place()
    const raf = requestAnimationFrame(place)
    const observer = new ResizeObserver(place)
    observer.observe(el)
    const layers = new MutationObserver((records) => {
      const moved = records.some((record) => {
        const target = record.target instanceof Element ? record.target : record.target.parentElement
        if (target?.closest(ABOVE_PANEL) || (record.attributeName === 'open' && target?.matches(LAUNCH_OPTIONS))) return true
        const nodes = [...record.addedNodes, ...record.removedNodes]
        return nodes.some((node) => node instanceof Element && (node.matches(ABOVE_PANEL) || node.querySelector(ABOVE_PANEL)))
      })
      if (moved) place()
    })
    layers.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'open'] })
    window.addEventListener('resize', place)
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      observer.disconnect()
      layers.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [active, view])

  useEffect(() => () => void view.hide(), [view])

  return host
}
