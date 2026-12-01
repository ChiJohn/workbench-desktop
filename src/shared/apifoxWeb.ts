export const COMPANY_APIFOX_ORIGIN = 'https://apifox-web.evertro.tech'
export const COMPANY_APIFOX_WEB_URL = `${COMPANY_APIFOX_ORIGIN}/`

const APIFOX_HOSTS = new Set(['apifox-web.evertro.tech', 'app.apifox.com', 'apifox.com'])

export interface ApifoxApiRef {
  url: string
  projectId: string
  apiId: string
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

/** 写进 Multica 任务评论的正文。 */
export function apifoxIssueComment(api: ApifoxApiRef, title?: string): string {
  const name = title?.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  const heading = name && !/^apifox$/i.test(name) ? `接口：${name}` : `接口 ${api.apiId}`
  return `${heading}\n\n${api.url}`
}
