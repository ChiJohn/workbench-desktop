import { join } from 'node:path'
import type { HostTool } from '../../shared/types'

export interface HostPresence {
  git: boolean
  node: boolean
  wechat: boolean
  multica: boolean
  claude: boolean
  cursor: boolean
}

/** 只列出状态。安装包不附带这些工具。 */
export function hostTools(found: HostPresence): HostTool[] {
  return [
    { id: 'git', label: 'Git', ok: found.git, hint: '仓库状态、提交和推送需要 Git' },
    { id: 'node', label: 'Node', ok: found.node, hint: '运行项目脚本需要 Node' },
    { id: 'wechat', label: '微信开发者工具', ok: found.wechat, hint: '小程序预览和上传需要它，并在工具里开启服务端口' },
    { id: 'multica', label: 'Multica', ok: found.multica, hint: '派单和本机任务需要 Multica 桌面端或命令行' },
    { id: 'ai', label: 'Claude 或 Cursor', ok: found.claude || found.cursor, hint: '写汇报和终端里的 AI 需要 Claude 或 Cursor' }
  ]
}

export function cursorAgentInstalled(env: NodeJS.ProcessEnv, exists: (path: string) => boolean): boolean {
  if (!env.LOCALAPPDATA) return false
  const root = join(env.LOCALAPPDATA, 'cursor-agent')
  return exists(join(root, 'versions')) || exists(join(root, 'index.js'))
}
