export interface LookupPage {
  name: string
  route: string
  file: string
}

export interface LookupApi {
  name: string
  method: string
  path: string
  file: string
}

export interface AppRoute {
  route: string
  tab?: string
}

const PAGE_EXT = ['.tsx', '.ts', '.jsx', '.vue', '.js']

export function stripSourceComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function quoted(block: string): string[] {
  return [...block.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]).filter(Boolean)
}

export function parseAppConfig(source: string): AppRoute[] {
  const text = stripSourceComments(source)
  const split = text.search(/subpackages\s*:/i)
  const head = split >= 0 ? text.slice(0, split) : text
  const main = head.match(/pages\s*:\s*\[([\s\S]*?)\]/)
  const routes = new Map<string, AppRoute>()
  for (const route of quoted(main?.[1] ?? '')) routes.set(route, { route })
  const rest = split >= 0 ? text.slice(split) : ''
  for (const match of rest.matchAll(/root\s*:\s*['"]([^'"]+)['"][\s\S]*?pages\s*:\s*\[([\s\S]*?)\]/g)) {
    const root = match[1].replace(/\/+$/, '')
    for (const page of quoted(match[2])) {
      const route = `${root}/${page.replace(/^\/+/, '')}`
      routes.set(route, { route })
    }
  }
  for (const match of text.matchAll(/pagePath\s*:\s*['"]([^'"]+)['"][\s\S]{0,240}?text\s*:\s*['"]([^'"]+)['"]/g)) {
    const route = match[1].replace(/^\/+/, '')
    const current = routes.get(route) ?? { route }
    current.tab = match[2].trim()
    routes.set(route, current)
  }
  return [...routes.values()]
}

export function parsePagesJson(source: string): AppRoute[] {
  let parsed: {
    pages?: { path?: string; style?: { navigationBarTitleText?: string } }[]
    subPackages?: { root?: string; pages?: ({ path?: string; style?: { navigationBarTitleText?: string } } | string)[] }[]
  }
  try {
    parsed = JSON.parse(source) as typeof parsed
  } catch {
    return []
  }
  const routes: AppRoute[] = []
  for (const page of parsed.pages ?? []) {
    if (!page.path) continue
    routes.push({ route: page.path, tab: titleOf(page.style?.navigationBarTitleText) })
  }
  for (const pack of parsed.subPackages ?? []) {
    const root = (pack.root ?? '').replace(/\/+$/, '')
    for (const page of pack.pages ?? []) {
      const path = typeof page === 'string' ? page : page.path
      if (!path) continue
      const name = typeof page === 'string' ? '' : titleOf(page.style?.navigationBarTitleText)
      routes.push({ route: root ? `${root}/${path.replace(/^\/+/, '')}` : path, tab: name })
    }
  }
  return routes
}

function titleOf(value?: string): string | undefined {
  const text = value?.trim()
  if (!text || text === 'WeChat') return undefined
  return text
}

export function pageTitle(source: string): string {
  const nav = source.match(/<NavTitle\b[^>]*\btitle=["']([^"']+)["']/) ?? source.match(/<NavTitle\b[^>]*\btitle=\{["']([^"']+)["']\}/)
  if (nav?.[1].trim()) return nav[1].trim()
  const config = source.match(/(?:navigationBarTitleText|defaultTitle)\s*:\s*['"]([^'"]+)['"]/)
  return titleOf(config?.[1]) ?? ''
}

export function parseApis(source: string, routes: Set<string>): { method: string; path: string }[] {
  const found: { method: string; path: string }[] = []
  const seen = new Set<string>()
  for (const match of source.matchAll(/request\.(post|get|put|delete|patch)\(\s*['"`]([^'"`]+)['"`]/gi)) {
    const method = match[1].toUpperCase()
    const path = match[2].split('?')[0].trim()
    if (!path || path.includes('${') || isPagePath(path, routes)) continue
    const key = `${method} ${path}`
    if (seen.has(key)) continue
    seen.add(key)
    found.push({ method, path: path.startsWith('/') ? path : `/${path}` })
  }
  return found
}

function isPagePath(path: string, routes: Set<string>): boolean {
  const bare = path.replace(/^\/+/, '').split('?')[0]
  return bare.includes('/pages/') || bare.startsWith('pages/') || routes.has(bare)
}

export function lookupFile(route: string, files: Set<string>): string {
  for (const ext of PAGE_EXT) {
    const candidate = `src/${route}${ext}`
    if (files.has(candidate)) return candidate
  }
  return ''
}

export function renderLookup(project: string, pages: LookupPage[], apis: LookupApi[], updated: string): string {
  const pageRows = pages.map((page) => `| ${cell(page.name)} | \`${cell(page.route)}\` | \`${cell(page.file)}\` |`)
  const apiRows = apis.map((api) => `| ${cell(api.name)} | \`${cell(`${api.method} ${api.path}`)}\` | \`${cell(api.file)}\` |`)
  return [
    '---',
    'type: lookup',
    `project: ${project}`,
    'generated: true',
    `updated: ${updated}`,
    '---',
    '',
    `# ${project} 检索`,
    '',
    '生成稿，供笔记搜索和助手查询页面、接口。手写说明仍在主页和知识笔记。',
    '',
    '## 页面',
    '',
    '| 名称 | 路径 | 文件 |',
    '| --- | --- | --- |',
    ...(pageRows.length ? pageRows : ['|  | 没有扫到页面 |  |']),
    '',
    '## 接口',
    '',
    '| 名称 | 接口 | 文件 |',
    '| --- | --- | --- |',
    ...(apiRows.length ? apiRows : ['|  | 没有扫到接口 |  |']),
    ''
  ].join('\n')
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

export function apiName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.join('/') || path
}
