import { buildAgentTerminalCommand } from '../../core/agent/protocol'
import type { AgentChatMode, AgentProvider } from '../../shared/types'
import type { PaneId } from '../../shared/workbenchLayout'
import { api, unwrap } from './api'
import { useAgentChats } from './stores/agentChats'
import { useShells } from './stores/shells'
import { toast } from './stores/toast'
import { useUi } from './stores/ui'
import { defaultShellKind } from './terminalPanel'
import { ensureTerminal, focusTerminal } from './terminals'

const PROVIDER_TITLES: Record<AgentProvider, string> = {
  cursor: 'cursor-agent',
  acp: 'ACP',
  claude: 'Claude',
  codex: 'Codex'
}

export async function openAgentChat(
  projectId: string,
  provider: AgentProvider = 'cursor',
  paneId?: PaneId,
  mode: AgentChatMode = 'agent'
): Promise<boolean> {
  try {
    const session = await unwrap(api.agent.open(projectId, provider, mode))
    useAgentChats.getState().upsert(session)
    useUi.getState().openTab(
      {
        kind: 'chat',
        title: `聊天 · ${PROVIDER_TITLES[provider]}`,
        chatId: session.id,
        projectId,
        provider
      },
      paneId
    )
    return true
  } catch (error) {
    toast.error(error, '打开聊天失败')
    return false
  }
}

export async function openAgentInTerminal(
  projectId: string,
  provider: AgentProvider,
  remoteSessionId?: string | null,
  model?: string | null
): Promise<boolean> {
  const savedShell = defaultShellKind()
  // cursor-agent 在 Windows 下以 PowerShell 包装 hooks.json，在 Git Bash 中会因 MSYSTEM/SHELL 报错
  const shellKind = provider === 'cursor' && savedShell === 'bash' ? 'powershell' : savedShell
  let cursorDir: string | undefined
  if (provider === 'cursor') {
    const providers = await unwrap(api.agent.providers()).catch(() => [])
    cursorDir = providers.find((p) => p.id === 'cursor')?.installDir
  }
  const command = buildAgentTerminalCommand(provider, remoteSessionId, { shellKind, cursorDir, model })
  if (!command) {
    toast.failure('当前适配器不支持终端启动', '请切换到 cursor-agent / Claude / Codex')
    return false
  }
  try {
    const session = await unwrap(api.shell.open(projectId, 100, 24, shellKind))
    ensureTerminal(session.id, true)
    useShells.getState().upsert(session)
    useUi.getState().openTab({
      kind: 'terminal',
      title: `${PROVIDER_TITLES[provider]} 终端`,
      shellId: session.id,
      projectId
    })
    window.setTimeout(() => {
      void api.shell.write(session.id, `${command}\r`)
    }, 350)
    requestAnimationFrame(() => focusTerminal(session.id))
    return true
  } catch (error) {
    toast.error(error, '在终端打开失败')
    return false
  }
}