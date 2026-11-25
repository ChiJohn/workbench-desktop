import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { OpenerKind } from '../../shared/types'
import { execCommand } from '../exec'
import { AppError } from '../result'
import { buildLaunchCommand, type LaunchContext } from './launchCommand'

const SKIP_DIRS = new Set(['node_modules', '.git'])

/** 需要在 PATH 中存在的命令；explorer / start 为系统内置 */
function requiredBin(opener: OpenerKind, ctx: LaunchContext): string | null {
  if (opener === 'cursor') return 'cursor'
  if (opener === 'terminal' && ctx.terminal === 'wt') return 'wt'
  return null
}

/** cmd 对不存在的命令与正常程序可能返回相同的退出码，因此启动前用 where 检查 */
export async function ensureCommand(bin: string): Promise<void> {
  const r = await execCommand('where.exe', [bin], { timeoutMs: 5000 })
  if (r.code !== 0) throw new AppError('COMMAND_NOT_FOUND', `找不到命令：${bin}，请确认已安装并加入 PATH`, bin)
}

export function runDetached(command: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, detached: true, stdio: 'ignore', windowsHide: true })
    child.once('error', (err) => reject(new AppError('LAUNCH_FAILED', `启动失败：${err.message}`, command)))
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

function underBase(base: string, target: string): string | null {
  const rel = relative(resolve(base), resolve(target))
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  return rel
}

/**
 * 相对路径拼到当前目录。绝对路径如果在登记目录或某个工作树里，改接到当前目录的同一位置。
 * 例如主目录的 apps/Travel/dist，切到工作树后打开工作树里的 apps/Travel/dist。
 */
export function resolveMiniprogramRoot(activePath: string, override: string, bases: string[] = []): string {
  const raw = override.trim()
  let full = isAbsolute(raw) ? resolve(raw) : resolve(activePath, raw)
  if (isAbsolute(raw)) {
    const ordered = [activePath, ...bases].map((base) => resolve(base)).sort((a, b) => b.length - a.length)
    for (const base of ordered) {
      const rel = underBase(base, raw)
      if (rel === null) continue
      full = rel ? resolve(activePath, rel) : resolve(activePath)
      break
    }
  }
  if (!existsSync(full)) {
    throw new AppError('MINIPROGRAM_ROOT_MISSING', `小程序根目录不存在：${full}`, full)
  }
  if (!existsSync(join(full, 'project.config.json'))) {
    throw new AppError('PROJECT_CONFIG_NOT_FOUND', `这个目录里没有 project.config.json：${full}`, full)
  }
  return realpathSync(full)
}

export async function findMiniprogramRoot(repoPath: string): Promise<string> {
  if (existsSync(join(repoPath, 'project.config.json'))) return repoPath
  const entries = await readdir(repoPath, { withFileTypes: true }).catch(() => [])
  const dirs = entries
    .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort()
  const found = dirs.find((d) => existsSync(join(repoPath, d, 'project.config.json')))
  return found ? join(repoPath, found) : repoPath
}

export class LauncherService {
  async open(opener: OpenerKind, ctx: LaunchContext): Promise<void> {
    const bin = requiredBin(opener, ctx)
    if (bin) await ensureCommand(bin)
    if (opener === 'wechat' && ctx.wechatDevtoolsCli && !existsSync(ctx.wechatDevtoolsCli)) {
      throw new AppError('WECHAT_CLI_NOT_FOUND', '微信开发者工具 cli.bat 路径不存在，请在设置中修改', ctx.wechatDevtoolsCli)
    }
    const override = ctx.miniprogramRoot?.trim()
    const miniprogramRoot =
      opener === 'wechat'
        ? override
          ? resolveMiniprogramRoot(ctx.repoPath, override, ctx.pathBases)
          : await findMiniprogramRoot(ctx.repoPath)
        : undefined
    await runDetached(buildLaunchCommand(opener, { ...ctx, miniprogramRoot }))
  }
}
