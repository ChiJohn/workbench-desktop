import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeMulticaWebUrl } from '../../shared/multicaWeb'

export interface MulticaProfileRef {
  name: string
  appUrl?: string
}

/** localhost 和 127.0.0.1 视为同一个站点。 */
export function loopbackOrigin(input: string): string {
  const url = new URL(normalizeMulticaWebUrl(input))
  const host = url.hostname === '127.0.0.1' ? 'localhost' : url.hostname
  return `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`
}

/**
 * 内嵌页面和项目 id 必须来自同一个 Multica。
 * 本机页面优先用 app_url 相同的 profile，其次用名为 local 的 profile。
 */
export function profileForWebUrl(webUrl: string | null | undefined, profiles: MulticaProfileRef[], fallback?: string): string | undefined {
  let origin: string
  try {
    origin = loopbackOrigin(webUrl ?? '')
  } catch {
    return fallback
  }
  const matched = profiles.find((profile) => {
    if (!profile.appUrl) return false
    try {
      return loopbackOrigin(profile.appUrl) === origin
    } catch {
      return false
    }
  })
  if (matched) return matched.name
  if (origin.startsWith('http://localhost:') && profiles.some((profile) => profile.name === 'local')) return 'local'
  return fallback
}

/** 只读取 profile 名称和网页地址，不读取令牌。 */
export function readMulticaProfiles(
  env: { USERPROFILE?: string },
  readDir: (path: string) => string[] = readdirSync,
  readFile: (path: string, encoding: 'utf8') => string = readFileSync
): MulticaProfileRef[] {
  const root = join(env.USERPROFILE ?? '', '.multica', 'profiles')
  let names: string[]
  try {
    names = readDir(root)
  } catch {
    return []
  }
  return names.map((name) => {
    try {
      const parsed = JSON.parse(readFile(join(root, name, 'config.json'), 'utf8')) as { app_url?: unknown }
      return typeof parsed.app_url === 'string' && parsed.app_url ? { name, appUrl: parsed.app_url } : { name }
    } catch {
      return { name }
    }
  })
}
