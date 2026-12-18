import { apifoxApiFromUrl, isCompanyApifoxUrl } from './apifoxWeb'
import { multicaIssueKeyFromUrl } from './multicaWeb'

export type RecentWork = { id: string; title?: string } & (
  | { kind: 'project' | 'tapd' }
  | { kind: 'multica' | 'apifox'; url: string }
)

const LIMIT = 20

export function recentWorkKey(item: RecentWork): string {
  if ('url' in item) {
    const url = new URL(item.url)
    if (item.kind === 'multica') return `multica:${url.origin}${url.pathname.replace(/\/$/, '')}`
    const ref = apifoxApiFromUrl(item.url)
    return `apifox:${url.origin}:${ref?.projectId}:${ref?.apiId}`
  }
  return `${item.kind}:${item.id}`
}

function parseItem(value: unknown): RecentWork | null {
  if (!value || typeof value !== 'object') return null
  const { kind, id, url, title } = value as Record<string, unknown>
  if (typeof id !== 'string' || !id.trim()) return null
  const label = typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 250) } : {}
  if (kind === 'project' || kind === 'tapd') return { kind, id, ...label }
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null
  if (kind === 'multica' && multicaIssueKeyFromUrl(url) === id) return { kind, id, url, ...label }
  if (kind === 'apifox' && isCompanyApifoxUrl(url) && apifoxApiFromUrl(url)?.apiId === id) return { kind, id, url, ...label }
  return null
}

export function recordRecentWork(items: RecentWork[], candidate: RecentWork): RecentWork[] {
  const item = parseItem(candidate)
  if (!item) return items
  const key = recentWorkKey(item)
  const previous = items.find((entry) => recentWorkKey(entry) === key)
  const next = { ...previous, ...item }
  if (previous && items[0] === previous && previous.title === next.title &&
      (!('url' in next) || ('url' in previous && previous.url === next.url))) return items
  return [next, ...items.filter((entry) => entry !== previous)].slice(0, LIMIT)
}

export function readRecentWork(raw: string | null): RecentWork[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    const items: RecentWork[] = []
    for (const candidate of value) {
      const item = parseItem(candidate)
      if (!item) continue
      const key = recentWorkKey(item)
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
      if (items.length === LIMIT) break
    }
    return items
  } catch {
    return []
  }
}
