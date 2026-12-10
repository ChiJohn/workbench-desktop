import { AppError } from '../result'
import { isTapdImageUrl } from './descriptionParts'

const API = 'https://api.tapd.cn'
const MAX_BYTES = 8 * 1024 * 1024

export interface TapdImageData {
  mime: string
  base64: string
}

function imagePath(pageUrl: string): string {
  const url = new URL(pageUrl)
  const embedded = url.searchParams.get('src')
  if (embedded?.startsWith('/tfl/')) return embedded
  if (url.pathname.startsWith('/tfl/')) return `${url.pathname}${url.search}`
  return pageUrl
}

function sniff(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString('ascii') === 'GIF87a' || bytes.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif'
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp'
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
  return null
}

async function asImage(res: Response): Promise<TapdImageData | null> {
  if (!res.ok) return null
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null
  const header = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const mime = header.startsWith('image/') ? header : sniff(bytes)
  if (!mime) return null
  return { mime, base64: bytes.toString('base64') }
}

function downloadUrl(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const attachment = (body as { data?: { Attachment?: { download_url?: unknown } } }).data?.Attachment
  const url = attachment?.download_url
  if (typeof url !== 'string' || !url.trim()) return null
  return url.startsWith('//') ? `https:${url}` : url
}

/** 用 TAPD 令牌把正文里的图片地址换成可显示的内容。先走图片接口，再试原地址。 */
export async function loadTapdImage(input: {
  pageUrl: string
  workspaceId: string
  token: string
  fetchImpl?: typeof fetch
}): Promise<TapdImageData> {
  if (!isTapdImageUrl(input.pageUrl)) throw new AppError('TAPD_IMAGE', '这不是 TAPD 图片地址')
  const workspaceId = input.workspaceId.trim()
  if (!workspaceId) throw new AppError('TAPD_IMAGE', '缺少 TAPD 项目号')
  const fetchImpl = input.fetchImpl ?? fetch
  const headers = { Authorization: `Bearer ${input.token}` }
  const api = new URL('/files/get_image', API)
  api.searchParams.set('workspace_id', workspaceId)
  api.searchParams.set('image_path', imagePath(input.pageUrl))
  const apiRes = await fetchImpl(api.href, { headers }).catch(() => null)
  if (apiRes) {
    const bytes = Buffer.from(await apiRes.arrayBuffer())
    const inline = apiRes.ok ? await asImage(new Response(bytes, { status: apiRes.status, headers: apiRes.headers })) : null
    if (inline) return inline
    let download: string | null = null
    try {
      download = downloadUrl(JSON.parse(bytes.toString('utf8')))
    } catch {
      download = null
    }
    if (download) {
      const file = await asImage(await fetchImpl(download)).catch(() => null)
      if (file) return file
    }
  }
  const direct = await asImage(await fetchImpl(input.pageUrl, { headers })).catch(() => null)
  if (direct) return direct
  throw new AppError('TAPD_IMAGE', '图片没有加载出来')
}
