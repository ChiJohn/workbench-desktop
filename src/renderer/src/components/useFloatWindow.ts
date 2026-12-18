import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { api, unwrap } from '../api'
import { bindPopupTheme } from '../theme'

export interface FloatRect {
  x: number
  y: number
  width: number
  height: number
}

export function FloatHost({ body, children }: { body: HTMLElement | null; children: ReactNode }) {
  return body ? createPortal(children, body) : children
}

const FLOAT_EVENTS = ['click', 'dblclick', 'mousedown', 'mouseup', 'keydown', 'keyup', 'input', 'change', 'submit', 'contextmenu', 'pointerdown', 'pointerup', 'compositionstart', 'compositionend', 'beforeinput']

/** React 把事件绑在主窗口根节点上。小窗口里的点击要自己转给元素上的处理函数。 */
function bindFloatEvents(doc: Document): () => void {
  const fire = (event: Event) => {
    for (const node of event.composedPath()) {
      if (!node || typeof node !== 'object' || (node as Node).nodeType !== 1) continue
      const element = node as Element
      const props = reactProps(element)
      if (!props) continue
      callProp(props, propName(event.type), event, element)
      if (event.type === 'input' && isTextField(element)) callProp(props, 'onChange', event, element)
      if (event.type === 'change' && element.tagName === 'SELECT') callProp(props, 'onChange', event, element)
      if (event.type === 'click' && isCheckable(element)) callProp(props, 'onChange', event, element)
      if (event.cancelBubble) break
    }
  }
  for (const type of FLOAT_EVENTS) doc.addEventListener(type, fire)
  return () => {
    for (const type of FLOAT_EVENTS) doc.removeEventListener(type, fire)
  }
}

const PROP_NAME: Record<string, string> = {
  click: 'onClick',
  dblclick: 'onDoubleClick',
  mousedown: 'onMouseDown',
  mouseup: 'onMouseUp',
  keydown: 'onKeyDown',
  keyup: 'onKeyUp',
  input: 'onInput',
  submit: 'onSubmit',
  contextmenu: 'onContextMenu',
  pointerdown: 'onPointerDown',
  pointerup: 'onPointerUp',
  compositionstart: 'onCompositionStart',
  compositionend: 'onCompositionEnd',
  beforeinput: 'onBeforeInput'
}

function propName(type: string): string {
  return PROP_NAME[type] ?? ''
}

function reactProps(element: Element): Record<string, unknown> | null {
  for (const key of Object.keys(element)) {
    if (key.startsWith('__reactProps$')) return (element as unknown as Record<string, Record<string, unknown>>)[key] ?? null
  }
  return null
}

function callProp(props: Record<string, unknown>, name: string, event: Event, current: Element) {
  const handler = props[name]
  if (typeof handler !== 'function' || !name) return
  handler(eventFor(event, current))
}

function eventFor(event: Event, current: EventTarget): Event {
  return new Proxy(event, {
    get(target, prop, receiver) {
      if (prop === 'currentTarget') return current
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
}

function isTextField(element: Element): boolean {
  if (element.tagName === 'TEXTAREA') return true
  if (element.tagName !== 'INPUT') return false
  const type = (element as HTMLInputElement).type
  return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit'
}

function isCheckable(element: Element): boolean {
  if (element.tagName !== 'INPUT') return false
  const type = (element as HTMLInputElement).type
  return type === 'checkbox' || type === 'radio'
}

/** 把一块界面放到独立小窗口里。React 状态仍留在主窗口。 */
export function useFloatWindow(id: string, open: boolean) {
  const childRef = useRef<Window | null>(null)
  const placeRef = useRef<FloatRect | null>(null)
  const [body, setBody] = useState<HTMLElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const expandedRef = useRef(false)

  const apply = useCallback(
    (child: Window, rect: FloatRect) => {
      const modal = Boolean(child.document.querySelector('.modal-mask'))
      if (expandedRef.current !== modal) {
        expandedRef.current = modal
        setExpanded(modal)
        child.document.documentElement.classList.toggle('modal-open', modal)
      }
      const next = modal ? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight } : rect
      void unwrap(api.float.place(`wb-float-${id}`, next)).catch(() => undefined)
    },
    [id]
  )

  useEffect(() => {
    if (!open) {
      childRef.current?.close()
      childRef.current = null
      setBody(null)
      setFailed(false)
      expandedRef.current = false
      setExpanded(false)
      return
    }
    const child = window.open('about:blank', `wb-float-${id}`, 'popup')
    if (!child) {
      setFailed(true)
      return
    }
    const doc = child.document
    doc.open()
    doc.write('<!doctype html><html class="float-window"><head><meta charset="UTF-8"></head><body></body></html>')
    doc.close()
    for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
      doc.head.appendChild(node.cloneNode(true))
    }
    const unbindTheme = bindPopupTheme(doc)
    childRef.current = child
    setBody(doc.body)
    const unbind = bindFloatEvents(doc)
    const watch = new MutationObserver(() => {
      const hosted = childRef.current
      const rect = placeRef.current
      if (!hosted || hosted.closed || !rect) return
      const modal = Boolean(hosted.document.querySelector('.modal-mask'))
      if (modal === expandedRef.current) return
      apply(hosted, rect)
    })
    watch.observe(doc.body, { childList: true, subtree: true })
    return () => {
      unbindTheme()
      unbind()
      watch.disconnect()
      child.close()
      if (childRef.current === child) childRef.current = null
      expandedRef.current = false
      setBody(null)
    }
  }, [open, id, apply])

  const place = useCallback(
    (rect: FloatRect) => {
      placeRef.current = rect
      const child = childRef.current
      if (!child || child.closed) return
      apply(child, rect)
    },
    [apply]
  )

  return { body, failed, expanded, place }
}
