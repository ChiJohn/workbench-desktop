import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from '../stores/toast'
import { bindPopupTheme } from '../theme'

let detachedWindow: Window | null = null

export function focusDetachedTerminal(): boolean {
  if (!detachedWindow || detachedWindow.closed) return false
  detachedWindow.focus()
  return true
}

export function useTerminalWindow(onDetached: (detached: boolean) => void) {
  const slot = useRef<HTMLDivElement>(null)
  // Keep the portal container stable so React state and xterm DOM are not recreated.
  const [host] = useState(() => {
    const node = document.createElement('div')
    node.className = 'terminal-panel-host'
    return node
  })
  const [child, setChild] = useState<Window | null>(null)
  const cleanup = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    slot.current?.appendChild(host)
    return () => {
      cleanup.current?.()
      host.remove()
    }
  }, [host])

  const detach = () => {
    if (focusDetachedTerminal()) return
    const popup = window.open('about:blank', 'wb-terminal-window', 'popup')
    if (!popup) {
      toast.failure('未能打开终端窗口')
      return
    }
    const doc = popup.document
    doc.title = 'Workbench · 终端与日志'
    doc.documentElement.lang = 'zh-CN'
    doc.body.classList.add('terminal-window')
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      const clone = style.cloneNode(true) as HTMLElement
      if (style instanceof HTMLLinkElement) clone.setAttribute('href', style.href)
      doc.head.appendChild(clone)
    }
    const unbindTheme = bindPopupTheme(doc)
    detachedWindow = popup
    doc.body.appendChild(host)
    setChild(popup)
    onDetached(true)

    const dock = () => {
      if (detachedWindow !== popup) return
      detachedWindow = null
      popup.removeEventListener('pagehide', dock)
      unbindTheme()
      slot.current?.appendChild(host)
      cleanup.current = null
      setChild(null)
      onDetached(false)
    }
    popup.addEventListener('pagehide', dock)
    cleanup.current = () => {
      dock()
      popup.close()
    }
    popup.focus()
  }

  return { slot, host, child, detach, dock: () => cleanup.current?.() }
}
