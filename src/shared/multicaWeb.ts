/** 工作台内嵌 Multica 的默认地址，对应本机 Docker。 */
export const DEFAULT_MULTICA_WEB_URL = 'http://localhost:3000'

/** 云端问题列表。面板可以临时打开，也可以把它设成默认地址。 */
export const CLOUD_MULTICA_WEB_URL = 'https://multica.ai/jinbi/issues'

const CLOUD_HOSTS = new Set(['multica.ai', 'www.multica.ai'])

/** 空值用默认地址。没有协议时补上 http://，并去掉路径末尾的斜杠。 */
export function normalizeMulticaWebUrl(input?: string | null): string {
  const raw = input?.trim() ?? ''
  if (!raw) return DEFAULT_MULTICA_WEB_URL
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `http://${raw}`
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return DEFAULT_MULTICA_WEB_URL
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')
    return `${url.origin}${path}${url.search}${url.hash}`
  } catch {
    return DEFAULT_MULTICA_WEB_URL
  }
}

function parseHttp(input: string): URL | null {
  try {
    const url = new URL(input)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url
  } catch {
    return null
  }
}

/** 云端、本机，或与当前配置同源的地址，可以留在内嵌面板里。 */
export function isEmbeddableMulticaUrl(input: string, base?: string | null): boolean {
  const url = parseHttp(input)
  if (!url) return false
  if (CLOUD_HOSTS.has(url.hostname)) return true
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return true
  try {
    return url.origin === new URL(normalizeMulticaWebUrl(base)).origin
  } catch {
    return false
  }
}

const PROJECT_PATH = /^\/([^/]+)\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i
const ISSUE_PATH = /^\/[^/]+\/issues\/([A-Za-z][A-Za-z0-9._-]*)(?:\/.*)?$/

/** 配置地址里的工作区短名；只有根地址时用调用方给出的短名。 */
export function multicaWorkspaceSlug(base: string | null | undefined, fallback = 'jinbi'): string {
  const path = new URL(normalizeMulticaWebUrl(base)).pathname
  const slug = path.split('/').filter(Boolean)[0]
  if (!slug || slug === 'projects' || slug === 'issues') return fallback
  return slug
}

/** 某个 Multica 项目在内嵌面板里的地址。 */
export function multicaProjectPage(base: string | null | undefined, projectId: string, slug?: string): string {
  const home = normalizeMulticaWebUrl(base)
  const workspace = slug || multicaWorkspaceSlug(home)
  return `${new URL(home).origin}/${workspace}/projects/${projectId}`
}

/** 从项目页地址取出 Multica 项目 id。其他页面返回 null。 */
export function multicaProjectIdFromUrl(input: string): string | null {
  const url = parseHttp(input)
  if (!url || !isEmbeddableMulticaUrl(input)) return null
  return url.pathname.match(PROJECT_PATH)?.[2] ?? null
}

/** 某条任务在内嵌面板里的地址。 */
export function multicaIssuePage(base: string | null | undefined, identifier: string, slug?: string): string {
  const home = normalizeMulticaWebUrl(base)
  const workspace = slug || multicaWorkspaceSlug(home)
  return `${new URL(home).origin}/${workspace}/issues/${identifier}`
}

/** 从任务页地址取出编号，例如 JINB-1。列表和其他页面返回 null。 */
export function multicaIssueKeyFromUrl(input: string): string | null {
  const url = parseHttp(input)
  if (!url || !isEmbeddableMulticaUrl(input)) return null
  return url.pathname.match(ISSUE_PATH)?.[1] ?? null
}

/** 工作区首页、任务列表、任务页、项目页。静态资源和更深的地址不算，避免子框架把侧栏关掉。 */
export function isMulticaAppPage(input: string): boolean {
  const url = parseHttp(input)
  if (!url || !isEmbeddableMulticaUrl(input)) return false
  if (url.pathname.includes('.')) return false
  return url.pathname.split('/').filter(Boolean).length <= 3
}

/**
 * 把一次跳转落到配置的 Multica 上。
 * 问题链接只替换来源，保留路径；不是 Multica 的链接返回 null。
 */
export function multicaPanelUrl(link?: string | null, base?: string | null): string | null {
  const home = normalizeMulticaWebUrl(base)
  if (!link?.trim()) return home
  if (!isEmbeddableMulticaUrl(link, home)) return null
  const target = parseHttp(link)
  if (!target || target.pathname === '/') return home
  const homeUrl = new URL(home)
  return `${homeUrl.origin}${target.pathname}${target.search}${target.hash}`
}
