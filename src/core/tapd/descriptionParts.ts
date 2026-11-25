export type DescPart = { kind: 'text'; text: string } | { kind: 'image'; url: string }

const MARKED = /^\[图片\]\s+(https?:\/\/\S+)\s*$/
const INLINE = /https?:\/\/[^\s<>"]+\.(?:png|jpe?g|gif|webp|bmp)(?:\?[^\s<>"]*)?/gi

/** 把 TAPD 纯文本正文拆成文字和可预览的图片地址 */
export function descriptionParts(text: string): DescPart[] {
  if (!text.trim()) return []
  const parts: DescPart[] = []
  const pushText = (value: string) => {
    if (!value) return
    const last = parts[parts.length - 1]
    if (last?.kind === 'text') last.text += value
    else parts.push({ kind: 'text', text: value })
  }

  const lines = text.split('\n')
  lines.forEach((line, index) => {
    const marked = line.match(MARKED)
    if (marked) {
      parts.push({ kind: 'image', url: marked[1] })
    } else {
      let cursor = 0
      for (const match of line.matchAll(INLINE)) {
        const at = match.index ?? 0
        pushText(line.slice(cursor, at))
        parts.push({ kind: 'image', url: match[0] })
        cursor = at + match[0].length
      }
      pushText(line.slice(cursor))
    }
    if (index < lines.length - 1) pushText('\n')
  })
  return parts
}

export function isTapdImageUrl(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl)
    return url.protocol === 'https:' && (url.hostname === 'tapd.cn' || url.hostname.endsWith('.tapd.cn'))
  } catch {
    return false
  }
}
