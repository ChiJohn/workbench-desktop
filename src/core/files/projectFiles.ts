import { lstat, open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ProjectFileEntry, ProjectFileListResult, ProjectFilePreview } from '../../shared/types'
import { AppError } from '../result'

const MAX_DIR_ENTRIES = 500
const MAX_TEXT_BYTES = 200_000
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export const DEFAULT_HIDDEN_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'out',
  'build',
  '.turbo',
  '.next',
  '.nuxt',
  '.cache',
  'coverage',
  '.pnpm-store',
  '.DS_Store'
])

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp'
}

function normalizeRelPath(relPath: string): string {
  const cleaned = relPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!cleaned || cleaned === '.') return ''
  if (isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath) || cleaned.includes('\0')) {
    throw new AppError('INVALID_PATH', '不允许访问仓库外路径')
  }
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.some((p) => p === '..')) {
    throw new AppError('INVALID_PATH', '不允许访问仓库外路径')
  }
  return parts.join('/')
}

function checkInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return !rel || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** 校验并解析仓库内路径；防止 `..` 或符号链接逃逸到仓库之外。 */
export async function resolveProjectEntry(rootPath: string, relPath: string): Promise<{ full: string; rel: string; realRoot: string }> {
  const rel = normalizeRelPath(relPath)
  const realRoot = await realpath(rootPath)
  const full = rel ? resolve(realRoot, rel) : realRoot
  if (!checkInside(realRoot, full)) {
    throw new AppError('INVALID_PATH', '不允许访问仓库外路径')
  }
  const realTarget = await realpath(full).catch(() => null)
  if (!realTarget) {
    throw new AppError('FILE_NOT_FOUND', `找不到文件或目录：${rel || '.'}`)
  }
  if (!checkInside(realRoot, realTarget)) {
    throw new AppError('INVALID_PATH', '路径指向仓库之外，已阻止访问')
  }
  return { full: realTarget, rel, realRoot }
}

/** 懒加载读取单层目录，默认跳过 node_modules / .git / dist 等噪音目录。 */
export async function listProjectDir(
  rootPath: string,
  relDir = '',
  options: { showIgnored?: boolean } = {}
): Promise<ProjectFileListResult> {
  const { full, rel } = await resolveProjectEntry(rootPath, relDir)
  const info = await stat(full)
  if (!info.isDirectory()) {
    throw new AppError('INVALID_PATH', `不是目录：${rel || '.'}`)
  }
  const dirents = await readdir(full, { withFileTypes: true })
  const entries: ProjectFileEntry[] = []

  for (const dirent of dirents) {
    const ignored = DEFAULT_HIDDEN_NAMES.has(dirent.name)
    if (ignored && !options.showIgnored) continue
    let isDir = dirent.isDirectory()
    const childFull = join(full, dirent.name)
    let size: number | undefined
    let mtimeMs: number | undefined
    if (dirent.isSymbolicLink()) {
      const targetStat = await stat(childFull).catch(() => null)
      if (!targetStat) continue
      isDir = targetStat.isDirectory()
      if (!isDir) size = targetStat.size
      mtimeMs = targetStat.mtimeMs
    } else if (!isDir) {
      const fileStat = await lstat(childFull).catch(() => null)
      if (fileStat) {
        size = fileStat.size
        mtimeMs = fileStat.mtimeMs
      }
    }
    const childRel = rel ? `${rel}/${dirent.name}` : dirent.name
    entries.push({
      path: childRel,
      name: dirent.name,
      kind: isDir ? 'dir' : 'file',
      ...(size !== undefined && { size }),
      ...(mtimeMs !== undefined && { mtimeMs }),
      ...(ignored && { ignored: true })
    })
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN', { sensitivity: 'base' })
  })

  const truncated = entries.length > MAX_DIR_ENTRIES
  return {
    dir: rel,
    entries: truncated ? entries.slice(0, MAX_DIR_ENTRIES) : entries,
    truncated
  }
}

/** 读取仓库内文件的只读预览（文本截断至 200KB，位图图片转 data URL 上限 5MB）。 */
export async function readProjectFile(rootPath: string, relPath: string): Promise<ProjectFilePreview> {
  if (!relPath.trim()) throw new AppError('INVALID_PATH', '请选择要预览的文件')
  const { full, rel } = await resolveProjectEntry(rootPath, relPath)
  const info = await stat(full)
  if (!info.isFile()) {
    throw new AppError('INVALID_PATH', `不是文件：${rel}`)
  }

  const ext = extname(rel).toLowerCase()
  const mime = IMAGE_MIME[ext]
  if (mime) {
    if (info.size > MAX_IMAGE_BYTES) {
      return { kind: 'binary', path: rel, size: info.size, reason: '图片超过 5MB，请用外部工具打开' }
    }
    const buf = await readFile(full)
    return { kind: 'image', path: rel, size: info.size, mime, dataUrl: `data:${mime};base64,${buf.toString('base64')}` }
  }

  const readLen = Math.min(info.size, MAX_TEXT_BYTES)
  const buf = Buffer.alloc(readLen)
  if (readLen > 0) {
    const handle = await open(full, 'r')
    try {
      await handle.read(buf, 0, readLen, 0)
    } finally {
      await handle.close()
    }
  }
  if (buf.includes(0)) {
    return { kind: 'binary', path: rel, size: info.size, reason: '二进制文件，无法文本预览' }
  }
  return {
    kind: 'text',
    path: rel,
    size: info.size,
    text: buf.toString('utf8').replace(/\r\n/g, '\n'),
    truncated: info.size > MAX_TEXT_BYTES,
    isMarkdown: ext === '.md' || ext === '.mdx'
  }
}
