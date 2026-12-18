import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Prefs } from '../../../shared/types'
import { api, unwrap } from '../api'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { placePanel } from '../../../shared/fabPosition'
import { FloatHost, useFloatWindow } from './useFloatWindow'
import { TodoPanel } from './TodoPanel'

const SAVE_DELAY = 1500

export function StickyNote({ prefs }: { prefs?: Prefs }) {
  const open = useUi((s) => s.stickyOpen)
  const setOpen = useUi((s) => s.setStickyOpen)
  const todoTarget = useUi((s) => s.todoTarget)
  const [tab, setTab] = useState<'note' | 'todo'>('note')
  const [composeTick, setComposeTick] = useState(0)
  const [text, setText] = useState('')
  const [dirty, setDirty] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const float = useFloatWindow('sticky', open)

  useEffect(() => {
    if (todoTarget) setTab('todo')
  }, [todoTarget])

  const load = useCallback(async () => {
    const content = await unwrap(api.stickyNote.read())
    setText(content)
    setDirty(false)
  }, [])

  useEffect(() => {
    if (!open || tab !== 'note') return
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [open, tab, load])

  const save = useCallback(async (value: string) => {
    await unwrap(api.stickyNote.write(value))
    setDirty(false)
  }, [])

  const onChange = (value: string) => {
    setText(value)
    setDirty(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(value), SAVE_DELAY)
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      const root = float.body?.ownerDocument ?? document
      if (e.key === 'Escape' && !root.querySelector('.modal-mask')) setOpen(false)
    }
    const hosts = new Set<Window>([window])
    const child = float.body?.ownerDocument.defaultView
    if (child) hosts.add(child)
    hosts.forEach((host) => host.addEventListener('keydown', onKey))
    return () => hosts.forEach((host) => host.removeEventListener('keydown', onKey))
  }, [open, float.body])

  useEffect(
    () =>
      api.on.todoCompose(() => {
        setOpen(true)
        setTab('todo')
        setComposeTick((tick) => tick + 1)
      }),
    []
  )

  const [anchor, setAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const update = () => {
      const node = document.querySelector('[data-tool="sticky"]')
      if (!(node instanceof HTMLElement)) return
      const box = node.getBoundingClientRect()
      const width = 320
      const height = 360
      const origin = placePanel({ x: box.left, y: box.top }, { w: width, h: height }, { w: window.innerWidth, h: window.innerHeight }, box.width, undefined, undefined, box.height)
      const rect = { x: origin.x, y: origin.y, width, height }
      setAnchor((current) => (current && current.x === rect.x && current.y === rect.y && current.width === rect.width && current.height === rect.height ? current : rect))
      float.place(rect)
    }
    update()
    const bar = document.querySelector('.toolbar-actions')
    const observer = new MutationObserver(update)
    if (bar) observer.observe(bar, { childList: true })
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [open, float.body, float.place])

  const openInObsidian = async () => {
    const file = tab === 'todo' ? '待办.md' : '便利贴.md'
    try {
      await unwrap(api.tapd.openCard(file))
    } catch (e) {
      toast.error(e, '打开失败')
    }
  }

  return (
    <>
      {open && (float.body || float.failed) && (
        <FloatHost body={float.body}>
          <div
            className={`sticky-panel${tab === 'todo' ? ' todo' : ''}${float.body ? ' in-float' : ''}${float.expanded ? ' anchored' : ''}`}
            style={
              float.body && !float.expanded
                ? undefined
                : anchor
                  ? { left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height, right: 'auto', bottom: 'auto' }
                  : undefined
            }
          >
          <div className="sticky-head">
            <div className="sticky-tabs">
              <button className={tab === 'note' ? 'on' : ''} onClick={() => setTab('note')}>
                便利贴
              </button>
              <button className={tab === 'todo' ? 'on' : ''} onClick={() => setTab('todo')}>
                待办
              </button>
            </div>
            <button className="btn btn-small btn-ghost" onClick={() => void openInObsidian()}>
              在 Obsidian 打开
            </button>
          </div>
          {tab === 'note' ? (
            <>
              <textarea className="sticky-input" value={text} onChange={(e) => onChange(e.target.value)} placeholder="随手记…" />
              <div className="sticky-foot">
                <span className="hint">{dirty ? '未保存' : '已保存'}</span>
              </div>
            </>
          ) : (
            <TodoPanel prefs={prefs} composeTick={composeTick} />
          )}
          </div>
        </FloatHost>
      )}
    </>
  )
}
