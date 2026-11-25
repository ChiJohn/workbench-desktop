import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

export interface FilterOption {
  value: string
  label: string
  /** 额外参与匹配的文字，例如仓库路径。不显示在按钮上 */
  keywords?: string
}

interface Props {
  value: string
  options: FilterOption[]
  onChange(value: string): void
  emptyLabel?: string
  placeholder?: string
  disabled?: boolean
  className?: string
}

interface MenuBox {
  menu: CSSProperties
  listMax: number
}

function place(rect: DOMRect): MenuBox {
  const width = Math.min(360, Math.max(rect.width, 240))
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  const below = window.innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const openUp = below < 200 && above > below
  const space = Math.max(120, openUp ? above : below)
  return {
    listMax: Math.min(280, space - 48),
    menu: {
      left,
      width,
      ...(openUp ? { top: 'auto', bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4, bottom: 'auto' })
    }
  }
}

function matches(option: FilterOption, keyword: string): boolean {
  if (!keyword) return true
  return `${option.label} ${option.keywords ?? ''}`.toLowerCase().includes(keyword)
}

export function FilterSelect({ value, options, onChange, emptyLabel, placeholder = '过滤项目', disabled, className }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [box, setBox] = useState<MenuBox | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const keyword = query.trim().toLowerCase()
  const rows = useMemo((): FilterOption[] => {
    const matched = options.filter((option) => matches(option, keyword))
    const empty: FilterOption[] = emptyLabel && (!keyword || emptyLabel.toLowerCase().includes(keyword)) ? [{ value: '', label: emptyLabel }] : []
    return [...empty, ...matched]
  }, [options, keyword, emptyLabel])

  const selected = options.find((option) => option.value === value)
  const buttonText = selected?.label ?? (value === '' ? emptyLabel : undefined) ?? '请选择'

  useEffect(() => {
    if (!disabled) return
    setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const node = event.target as Node
      if (rootRef.current?.contains(node) || menuRef.current?.contains(node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const update = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect || rect.width === 0) return
      setBox(place(rect))
    }
    update()
    document.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      document.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const row = menuRef.current?.querySelector('.dropdown-item-row.cursor')
    row?.scrollIntoView({ block: 'nearest' })
  }, [open, cursor, rows.length])

  const choose = (next: string) => {
    setOpen(false)
    setQuery('')
    onChange(next)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (rows.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setCursor((index) => (index + step + rows.length) % rows.length)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[cursor]
      if (row) choose(row.value)
    }
  }

  const toggle = () => {
    if (disabled) return
    if (open) {
      setOpen(false)
      return
    }
    const full = emptyLabel ? [{ value: '', label: emptyLabel }, ...options] : options
    const index = full.findIndex((row) => row.value === value)
    setQuery('')
    setCursor(index >= 0 ? index : 0)
    setOpen(true)
  }

  return (
    <div className={`filter-select${className ? ` ${className}` : ''}`} ref={rootRef}>
      <button
        ref={buttonRef}
        className="filter-select-btn"
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{buttonText}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open &&
        box &&
        createPortal(
          <div className="dropdown filter-select-menu" style={box.menu} ref={menuRef}>
            <input
              autoFocus
              placeholder={placeholder}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setCursor(0)
              }}
              onKeyDown={onKeyDown}
            />
            <div className="dropdown-list" style={{ maxHeight: box.listMax }} role="listbox">
              {rows.map((row, index) => (
                <div
                  key={`${row.value}:${row.label}`}
                  className={`dropdown-item-row${row.value === value ? ' active' : ''}${index === cursor ? ' cursor' : ''}`}
                  onMouseEnter={() => setCursor(index)}
                >
                  <button className="dropdown-item" type="button" title={row.keywords || row.label} onClick={() => choose(row.value)}>
                    {row.label}
                  </button>
                </div>
              ))}
              {rows.length === 0 && <div className="hint">没有匹配的项目</div>}
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
