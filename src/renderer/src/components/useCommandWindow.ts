import { useCallback, useEffect, useRef, useState } from 'react'
import { COMMAND_WINDOW_NAME } from '../../../shared/commandWindow'
import { api, unwrap } from '../api'
import { bindPopupTheme } from '../theme'

/** The renderer stays in the main window; only the search UI moves into a detached window. */
export function useCommandWindow(open: boolean, setOpen: (open: boolean) => void, reset: () => void) {
  const child = useRef<Window | null>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)

  const closeChild = useCallback(() => {
    const popup = child.current
    child.current = null
    popup?.close()
    setHost(null)
  }, [])

  const dismiss = useCallback(() => {
    closeChild()
    setOpen(false)
  }, [closeChild, setOpen])

  useEffect(() => {
    if (!open) closeChild()
  }, [open, closeChild])

  useEffect(() => () => {
    const popup = child.current
    child.current = null
    popup?.close()
  }, [])

  useEffect(() => api.on.commandSearchToggle(() => {
    if (child.current && !child.current.closed) {
      dismiss()
      return
    }

    reset()
    const popup = window.open('about:blank', COMMAND_WINDOW_NAME, 'popup')
    if (!popup) {
      setOpen(true)
      void unwrap(api.commandWindow.revealMain()).catch(() => undefined)
      return
    }

    const doc = popup.document
    doc.title = '工作台搜索'
    doc.documentElement.lang = 'zh-CN'
    doc.body.classList.add('command-window')
    const unbindTheme = bindPopupTheme(doc)
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      const clone = style.cloneNode(true) as HTMLElement
      if (style instanceof HTMLLinkElement) clone.setAttribute('href', style.href)
      doc.head.appendChild(clone)
    }

    const onDismiss = () => {
      unbindTheme()
      if (child.current === popup) dismiss()
    }
    popup.addEventListener('blur', onDismiss)
    popup.addEventListener('pagehide', onDismiss)
    child.current = popup
    setHost(doc.body)
    setOpen(true)

    void unwrap(api.commandWindow.show()).catch(() => {
      if (child.current !== popup) return
      closeChild()
      void unwrap(api.commandWindow.revealMain()).catch(() => undefined)
    })
  }), [closeChild, dismiss, reset, setOpen])

  return { host, dismiss }
}
