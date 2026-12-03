export const COMPANY_APIFOX_ORIGIN = 'https://apifox-web.evertro.tech'
export const COMPANY_APIFOX_WEB_URL = `${COMPANY_APIFOX_ORIGIN}/`

const APIFOX_HOSTS = new Set(['apifox-web.evertro.tech', 'app.apifox.com', 'apifox.com'])

export interface ApifoxApiRef {
  url: string
  projectId: string
  apiId: string
  name?: string
  method?: string
  path?: string
}

export function isCompanyApifoxUrl(raw: string): boolean {
  try {
    return new URL(raw).hostname === 'apifox-web.evertro.tech'
  } catch {
    return false
  }
}

export function isApifoxHost(host: string): boolean {
  return APIFOX_HOSTS.has(host.replace(/^www\./, ''))
}

/** 接口详情页。路径和 hash 路由都认，例如 /project/1/apis/api-2。 */
export function apifoxApiFromUrl(raw: string): ApifoxApiRef | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (!isApifoxHost(url.hostname)) return null
  const path = `${url.pathname}${url.hash.replace(/^#/, '')}`
  const projectId = path.match(/\/project\/(\d+)/)?.[1]
  const apiId = path.match(/\/apis\/api-(\d+)/)?.[1]
  if (!projectId || !apiId) return null
  return { url: url.toString(), projectId, apiId }
}

/** 云端走 api.apifox.com，公司站点走自己的 /api。 */
export function apifoxOpenApiUrl(link: { url: string; projectId: string }): string {
  let host = ''
  try {
    host = new URL(link.url).hostname
  } catch {
    host = ''
  }
  const base = host === 'apifox-web.evertro.tech' ? `${COMPANY_APIFOX_ORIGIN}/api` : 'https://api.apifox.com'
  return `${base}/v1/projects/${link.projectId}/export-openapi?locale=zh-CN`
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
}

function projectIdFrom(raw: string): string {
  try {
    const url = new URL(raw)
    const path = `${url.pathname}${url.hash.replace(/^#/, '')}`
    return path.match(/\/projects?\/(\d+)/)?.[1] ?? ''
  } catch {
    return ''
  }
}

interface ApiBody {
  id: string
  projectId: string
  name: string
  method: string
  path: string
}

/** 只认单条接口。目录列表是数组，点开项目时会拉到，不能当成当前接口。 */
function readApiBody(body: string): ApiBody | null {
  try {
    const json = JSON.parse(body) as { data?: unknown }
    const data = json && typeof json === 'object' && json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? json.data : json
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const record = data as Record<string, unknown>
    const method = cleanText(record.method)
    const path = cleanText(record.path)
    if (!method || !path.startsWith('/')) return null
    const id = cleanText(record.id ?? record.apiId ?? record.httpApiId)
    const projectId = cleanText(record.projectId)
    const name = cleanText(record.name ?? record.title)
    return { id, projectId, name, method, path }
  } catch {
    return null
  }
}

export interface ApifoxDocumentSnapshot {
  name: string
  method: string
  endpoint: string
  pageUrl: string
}

const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'CONNECT', 'TRACE'])

/** 文档页把环境和域名拼好后显示。这里只留下接口路径。 */
function apiPath(endpoint: string): string {
  let raw = endpoint.replace(/\s+/g, ' ').trim()
  if (!raw || raw === 'https://' || raw === 'http://') return ''
  const variable = raw.match(/^(?:<<\s*baseUrl\s*>>|\{\{\s*baseUrl\s*\}\})\s*(.*)$/i)
  if (variable) raw = variable[1].trim()
  let path = raw
  if (/^https?:\/\//i.test(raw)) {
    try {
      path = new URL(raw).pathname
    } catch {
      return ''
    }
  }
  path = path.split(/[?#]/)[0].trim()
  if (!path.startsWith('/')) path = `/${path}`
  if (path === '/') return ''
  return path.slice(0, 300)
}

/**
 * 公司站点是接口文档页，地址栏停在项目上。
 * 打开一条接口时，页面上有方法、名称，以及拼好的地址。
 */
export function apifoxApiFromDocument(snapshot: ApifoxDocumentSnapshot): ApifoxApiRef | null {
  const method = cleanText(snapshot.method).toUpperCase()
  if (!HTTP_METHODS.has(method)) return null
  const path = apiPath(snapshot.endpoint)
  if (!path) return null
  let page: URL
  try {
    page = new URL(snapshot.pageUrl)
  } catch {
    return null
  }
  if (!isApifoxHost(page.hostname)) return null
  const name = cleanText(snapshot.name)
  const apiId = `${method}-${path}`.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'api'
  return {
    url: page.toString(),
    projectId: projectIdFrom(page.toString()),
    apiId,
    ...(name ? { name } : { name: path }),
    method,
    path
  }
}

/**
 * 点开一条接口时，页面会去拉 `/http-apis/{id}`。地址栏可以不变。
 * 列表接口（没有具体 id）返回 null。
 */
export function apifoxApiFromTraffic(requestUrl: string, body: string, pageUrl: string): ApifoxApiRef | null {
  let request: URL
  try {
    request = new URL(requestUrl)
  } catch {
    return null
  }
  const path = request.pathname.replace(/\/+$/, '')
  const nested = path.match(/\/projects\/(\d+)\/http-apis\/(\d+)$/)
  const single = path.match(/\/(?:http-apis|api-details)\/(\d+)$/)
  const fromUrl = nested ? { projectId: nested[1], apiId: nested[2] } : single ? { projectId: projectIdFrom(pageUrl), apiId: single[1] } : null
  if (!fromUrl) return null
  const detail = readApiBody(body)
  const projectId = fromUrl.projectId || detail?.projectId || ''
  const apiId = fromUrl.apiId || detail?.id || ''
  if (!apiId) return null
  let origin = COMPANY_APIFOX_ORIGIN
  try {
    origin = new URL(pageUrl).origin
  } catch {
    origin = request.origin || origin
  }
  const url = projectId ? `${origin}/project/${projectId}/apis/api-${apiId}` : pageUrl || requestUrl
  return {
    url,
    projectId,
    apiId,
    ...(detail?.name ? { name: detail.name } : {}),
    ...(detail?.method ? { method: detail.method.toUpperCase() } : {}),
    ...(detail?.path ? { path: detail.path } : {})
  }
}

/** 写进 Multica 任务评论的正文。 */
export function apifoxIssueComment(api: ApifoxApiRef, title?: string): string {
  const fromTitle = title?.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) ?? ''
  const name = api.name || (fromTitle && !/^apifox$/i.test(fromTitle) ? fromTitle : '')
  const heading = name ? `接口：${name}` : `接口 ${api.apiId}`
  const endpoint = [api.method?.toUpperCase(), api.path].filter(Boolean).join(' ')
  return [heading, ...(endpoint ? [endpoint] : []), '', api.url].join('\n')
}
