import { api, unwrap } from './api'
import { useShells } from './stores/shells'
import { toast } from './stores/toast'
import { useUi } from './stores/ui'
import { focusTerminal } from './terminals'

/** 找到当前上下文中活跃（或最近使用）的运行中终端会话。 */
export function activeRunningShellId(): string | null {
  const { sessions } = useShells.getState()
  const { activeContextKey, layouts, lastFocusedShellByContext } = useUi.getState()
  const layout = layouts[activeContextKey]
  const candidates: (string | null | undefined)[] = []

  if (layout) {
    const focused = layout.panes[layout.focusedPaneId]
    const focusedTab = focused.activeTabId ? layout.tabs[focused.activeTabId] : null
    if (focusedTab?.kind === 'terminal') candidates.push(focusedTab.shellId)

    const other = layout.panes[layout.focusedPaneId === 'primary' ? 'secondary' : 'primary']
    const otherTab = other.activeTabId ? layout.tabs[other.activeTabId] : null
    if (otherTab?.kind === 'terminal') candidates.push(otherTab.shellId)

    candidates.push(lastFocusedShellByContext[activeContextKey])

    for (const tab of Object.values(layout.tabs)) {
      if (tab.kind === 'terminal') candidates.push(tab.shellId)
    }
  } else {
    candidates.push(lastFocusedShellByContext[activeContextKey])
  }

  for (const id of candidates) {
    if (id && sessions[id]?.status === 'running') return id
  }
  return null
}

/**
 * 把文本填入当前上下文的运行中终端（不自动回车执行）。
 * 若当前上下文没有运行中的终端，自动回退复制到剪贴板并提示用户。
 */
export async function insertIntoTerminal(text: string, label = '内容'): Promise<boolean> {
  const id = activeRunningShellId()
  if (!id) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`当前工作树没有运行中的终端，已复制${label}到剪贴板`)
    } catch (error) {
      toast.error(error, '当前工作树没有运行中的终端，复制失败')
    }
    return false
  }
  try {
    await unwrap(api.shell.write(id, text))
    useUi.getState().setLogTab({ kind: 'shell', id })
    focusTerminal(id)
    toast.success(`已填入当前终端：${label}`)
    return true
  } catch (error) {
    toast.error(error, '写入终端失败')
    return false
  }
}