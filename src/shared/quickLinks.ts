import type { QuickLink } from './types'

/** 尚未自定义时显示的默认收藏 */
export const DEFAULT_QUICK_LINKS: QuickLink[] = [
  { name: 'Apifox', url: 'https://apifox-web.evertro.tech/' },
  { name: 'Figma', url: 'https://www.figma.com' },
  { name: 'TAPD', url: 'https://www.tapd.cn' },
  { name: 'CNB', url: 'https://cnb.cool' }
]

export function bookmarkList(links?: QuickLink[]): QuickLink[] {
  return links ?? DEFAULT_QUICK_LINKS
}

export function prepareBookmark(name: string, url: string): QuickLink | { error: string } {
  const href = url.trim()
  if (!/^https?:\/\//i.test(href)) return { error: '只接受 http 或 https 链接' }
  let host = ''
  try {
    host = new URL(href).host
  } catch {
    return { error: '这个网址无法识别' }
  }
  if (!host) return { error: '这个网址无法识别' }
  return { name: name.trim() || host, url: href }
}
