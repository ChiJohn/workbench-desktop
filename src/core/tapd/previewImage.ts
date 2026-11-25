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
  return `${url.pathname}${url.search}`
}

async function asImage(res: Response): Promise<TapdImageData | null> {
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!res.ok || !mime.startsWith('image/')) return null
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null
  return { mime, base64: bytes.toString('base64') }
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
  const fromApi = await asImage(await fetchImpl(api.href, { headers })).catch(() => null)
  if (fromApi) return fromApi
  const direct = await asImage(await fetchImpl(input.pageUrl, { headers })).catch(() => null)
  if (direct) return direct
  throw new AppError('TAPD_IMAGE', '图片没有加载出来')
}
