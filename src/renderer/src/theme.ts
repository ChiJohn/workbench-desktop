export type UiTheme = 'warm' | 'obsidian'

export const THEME_STORAGE_KEY = 'wb.theme'

export const UI_THEMES: { id: UiTheme; label: string; desc: string }[] = [
  { id: 'warm', label: '浅色', desc: 'Multica 暖纸浅色 · 琥珀强调 · 暖色终端' },
  { id: 'obsidian', label: '暗色', desc: '暗曜暗色 · 纯净炭黑与冰蓝强调' }
]

interface ThemeDocument {
  documentElement: { dataset: Record<string, string | undefined> }
  defaultView?: { closed?: boolean } | null
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const VALID = new Set<string>(UI_THEMES.map((item) => item.id))
const popupDocs = new Set<ThemeDocument>()
const listeners = new Set<(theme: UiTheme) => void>()

export function onThemeChange(listener: (theme: UiTheme) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function currentTheme(): UiTheme {
  const attr = getDocument()?.documentElement.dataset.theme
  if (attr && VALID.has(attr)) return attr as UiTheme
  return loadTheme()
}

function getDocument(): ThemeDocument | undefined {
  return (globalThis as { document?: ThemeDocument }).document
}

function getStorage(): StorageLike | undefined {
  return (globalThis as { localStorage?: StorageLike }).localStorage
}

export function loadTheme(): UiTheme {
  try {
    const raw = getStorage()?.getItem(THEME_STORAGE_KEY)
    if (raw && VALID.has(raw)) return raw as UiTheme
    if (raw === 'paper') return 'warm'
    if (raw === 'charcoal') return 'obsidian'
  } catch {
    // ignore storage errors
  }
  return 'warm'
}

export function nextTheme(current: UiTheme): UiTheme {
  return current === 'warm' ? 'obsidian' : 'warm'
}

export function themeMeta(id: UiTheme) {
  return UI_THEMES.find((item) => item.id === id) ?? UI_THEMES[0]
}

export function applyTheme(theme: UiTheme): void {
  const doc = getDocument()
  if (doc) doc.documentElement.dataset.theme = theme
  for (const popup of popupDocs) {
    if (popup.defaultView?.closed) {
      popupDocs.delete(popup)
      continue
    }
    popup.documentElement.dataset.theme = theme
  }
  try {
    getStorage()?.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // ignore storage errors
  }
  for (const listener of listeners) listener(theme)
}

export function bindPopupTheme(doc: ThemeDocument): () => void {
  const current = getDocument()?.documentElement.dataset.theme || loadTheme()
  doc.documentElement.dataset.theme = current
  popupDocs.add(doc)
  return () => {
    popupDocs.delete(doc)
  }
}
