import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CnbTriggers } from '../../shared/types'
import { apiTriggerEvents, webTriggerButtons } from './config'

/** 从工作区里的 .cnb/web_trigger.yml 读按钮；没有这份文件时用 .cnb.yml 的 api_trigger。 */
export async function readLocalCnbTriggers(repoPath: string, branch: string): Promise<CnbTriggers> {
  const web = await readOptional(join(repoPath, '.cnb', 'web_trigger.yml'))
  if (web !== null) {
    const parsed = webTriggerButtons(web, branch)
    return { options: parsed.options, patterns: parsed.patterns, missing: null }
  }
  const root = await readOptional(join(repoPath, '.cnb.yml'))
  if (root !== null) {
    return {
      options: apiTriggerEvents(root, branch).map((event) => ({ name: event, event, description: '', env: {}, matched: true })),
      patterns: [],
      missing: null
    }
  }
  return { options: [], patterns: [], missing: 'file' }
}

async function readOptional(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') return null
    throw error
  }
}
