import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { AppError } from '../result'
import { projectFolder } from '../tasks/taskCard'
import { apiName, lookupFile, pageTitle, parseApis, parseAppConfig, parsePagesJson, renderLookup, type LookupApi, type LookupPage } from './catalog'

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', '__tests__', 'test'])
const SOURCE = /\.(tsx|ts|jsx|vue|js)$/
const TEST = /\.(test|spec)\.[^.]+$/

export interface LookupWriteResult {
  path: string
  pages: number
  apis: number
}

async function walk(dir: string, root: string, out: Map<string, string>): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, root, out)
      continue
    }
    if (!SOURCE.test(entry.name) || TEST.test(entry.name) || entry.name.endsWith('.d.ts')) continue
    const rel = relative(root, full).split(sep).join('/')
    try {
      out.set(rel, await readFile(full, 'utf8'))
    } catch {
      // 读不到的文件跳过
    }
  }
}

export async function scanRepo(repoPath: string): Promise<{ pages: LookupPage[]; apis: LookupApi[] }> {
  const files = new Map<string, string>()
  await walk(repoPath, repoPath, files)
  const config = files.get('src/app.config.ts') ?? files.get('src/app.config.js') ?? files.get('app.config.ts') ?? ''
  const pagesJson = files.get('src/pages.json') ?? files.get('pages.json') ?? ''
  const routes = config ? parseAppConfig(config) : parsePagesJson(pagesJson)
  const routeSet = new Set(routes.map((route) => route.route))
  const fileSet = new Set(files.keys())
  const pages: LookupPage[] = routes.map((route) => {
    const file = lookupFile(route.route, fileSet)
    const configFile = file ? file.replace(/\.(tsx|ts|jsx|vue|js)$/, '.config.ts') : ''
    const titled = (file && pageTitle(files.get(file) ?? '')) || (configFile && pageTitle(files.get(configFile) ?? '')) || route.tab || route.route.split('/').filter((part) => part !== 'index' && part !== 'pages').at(-1) || route.route
    return { name: titled, route: route.route, file }
  })
  const apis: LookupApi[] = []
  const seen = new Set<string>()
  for (const [file, source] of files) {
    if (file.endsWith('.config.ts')) continue
    for (const api of parseApis(source, routeSet)) {
      const key = `${api.method} ${api.path}`
      if (seen.has(key)) continue
      seen.add(key)
      apis.push({ name: apiName(api.path), method: api.method, path: api.path, file })
    }
  }
  pages.sort((a, b) => a.route.localeCompare(b.route))
  apis.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
  return { pages, apis }
}

export async function writeProjectLookup(input: { vaultPath: string; projectName: string; obsidianLink: string; repoPath: string; today: string }): Promise<LookupWriteResult> {
  const vault = input.vaultPath.trim()
  if (!vault) throw new AppError('VAULT_MISSING', '请先配置 vault 路径')
  const { pages, apis } = await scanRepo(input.repoPath)
  if (!pages.length && !apis.length) throw new AppError('LOOKUP_EMPTY', '没有扫到页面或接口')
  const rel = `${projectFolder(input.obsidianLink)}/检索.md`
  const full = join(vault, ...rel.split('/'))
  await mkdir(join(full, '..'), { recursive: true })
  await writeFile(full, renderLookup(input.projectName, pages, apis, input.today), 'utf8')
  return { path: rel, pages: pages.length, apis: apis.length }
}
