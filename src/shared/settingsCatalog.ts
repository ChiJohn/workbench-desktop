export type SettingsGroupId = 'general' | 'repos' | 'hotkeys' | 'integrations' | 'ai' | 'workflow'

export interface SettingsGroup {
  id: SettingsGroupId
  label: string
  description: string
  keywords: string
}

export interface SettingsTarget {
  id: string
  group: SettingsGroupId
  title: string
  keywords: string
}

export interface SettingsJumpTarget {
  group: SettingsGroupId
  elementId?: string
}

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    id: 'general',
    label: '基础与路径',
    description: 'Vault、目录、终端、工具、备份与仓库映射',
    keywords: '基础 路径 vault obsidian 代码目录 终端 开机 自启 微信 备份 恢复 收藏 仓库映射 general path backup'
  },
  {
    id: 'repos',
    label: '仓库',
    description: '管理项目默认打开方式、Apifox 地址、小程序目录、Worktree 与编辑/移除',
    keywords: '仓库 项目 worktree apifox 小程序 打开方式 编辑 移除 repo miniprogram opener'
  },
  {
    id: 'hotkeys',
    label: '快捷键',
    description: '全局与窗口内快捷键配置',
    keywords: '快捷键 热键 键盘 唤起 命令面板 搜索 待办 助手 hotkey shortcut keybinding ctrl'
  },
  {
    id: 'integrations',
    label: '外部集成',
    description: 'TAPD、Apifox、CNB 令牌与项目',
    keywords: '外部 集成 令牌 token tapd apifox cnb mcp 接口 构建 项目 integration'
  },
  {
    id: 'ai',
    label: 'AI 与 Multica',
    description: 'Multica 连接、工作区与本地执行模式',
    keywords: 'ai multica 智能体 工作区 网页 cli profile worktree in_place 本地目录 执行模式 项目对应'
  },
  {
    id: 'workflow',
    label: '知识与汇报',
    description: '日报/周报/月报、AI CLI 路径、知识库与定时检索',
    keywords: '知识 汇报 日报 周报 月报 提醒 写稿 claude codex cursor-agent obsidian 检索 扫描 report knowledge lookup'
  }
]

export const SETTINGS_TARGETS: readonly SettingsTarget[] = [
  // 基础与路径
  { id: 'settings-vault', group: 'general', title: 'Obsidian Vault 路径', keywords: '笔记 vault obsidian 初始化 路径' },
  { id: 'settings-code-root', group: 'general', title: '代码根目录', keywords: '代码 仓库 克隆 路径 codeRoot' },
  { id: 'settings-terminal', group: 'general', title: '默认终端与开机自启', keywords: '终端 terminal wt powershell 开机 自启 托盘 autoLaunch' },
  { id: 'settings-wechat', group: 'general', title: '微信开发者工具 CLI', keywords: '微信 小程序 wechat devtools cli.bat 令牌 预览 上传' },
  { id: 'settings-restore', group: 'general', title: '从 Vault 恢复偏好配置', keywords: '备份 恢复 backup prefs 迁移' },
  { id: 'settings-links', group: 'general', title: '收藏入口', keywords: '收藏 书签 快速链接 bookmarks' },
  { id: 'settings-repos', group: 'general', title: '仓库映射', keywords: '仓库 映射 项目 注册表 项目.md' },

  // 仓库
  { id: 'settings-repos-list', group: 'repos', title: '仓库配置与 Worktree 管理', keywords: '仓库 项目 worktree apifox 小程序 打开方式 编辑 移除 repo' },

  // 快捷键
  { id: 'settings-window-hotkey', group: 'hotkeys', title: '唤起窗口快捷键', keywords: '快捷键 热键 唤起 窗口 托盘 hotkey shortcut' },
  { id: 'settings-command-hotkey', group: 'hotkeys', title: '命令面板快捷键', keywords: '快捷键 热键 命令面板 搜索 Ctrl+P hotkey shortcut' },
  { id: 'settings-global-search', group: 'hotkeys', title: '全局命令搜索快捷键', keywords: '快捷键 热键 全局 搜索 浮窗 Ctrl+Alt+Space hotkey shortcut' },
  { id: 'settings-vault-hotkey', group: 'hotkeys', title: 'Vault 搜索快捷键', keywords: '快捷键 热键 vault obsidian 搜索 hotkey shortcut' },
  { id: 'settings-todo-hotkey', group: 'hotkeys', title: '新建待办快捷键', keywords: '快捷键 热键 待办 todo 新建 hotkey shortcut' },
  { id: 'settings-assistant-hotkey', group: 'hotkeys', title: '唤起助手快捷键', keywords: '快捷键 热键 助手 AI 悬浮 hotkey shortcut' },

  // 外部集成
  { id: 'settings-tapd', group: 'integrations', title: 'TAPD 令牌与参与项目', keywords: 'tapd 令牌 token 任务 需求 缺陷 项目' },
  { id: 'settings-apifox', group: 'integrations', title: 'Apifox 令牌与 MCP 配置', keywords: 'apifox 接口 令牌 token mcp' },
  { id: 'settings-cnb', group: 'integrations', title: 'CNB 构建令牌', keywords: 'cnb 构建 流水线 令牌 token' },

  // AI 与 Multica
  { id: 'settings-multica', group: 'ai', title: 'Multica 连接与网页地址', keywords: 'multica ai 智能体 工作区 网页 cli profile 连接' },
  { id: 'settings-multica-mode', group: 'ai', title: 'Multica 默认执行模式', keywords: 'multica worktree in_place 本地目录 执行模式' },
  { id: 'settings-multica-projects', group: 'ai', title: 'Multica 项目对应', keywords: 'multica worktree in_place 仓库 项目对应 执行模式' },

  // 知识与汇报
  { id: 'settings-report', group: 'workflow', title: '汇报与 AI CLI 路径', keywords: '汇报 周报 日报 月报 提醒 作者 claude codex cursor-agent 写稿' },
  { id: 'settings-knowledge', group: 'workflow', title: '知识库与 Obsidian CLI', keywords: '知识库 笔记 问答 obsidian cli 写稿 AI' },
  { id: 'settings-lookup', group: 'workflow', title: '定时检索更新', keywords: '检索 扫描 页面 接口 定时 检索.md' }
]

const GROUP_MAP = new Map<SettingsGroupId, SettingsGroup>(SETTINGS_GROUPS.map((g) => [g.id, g]))

export function settingsGroupById(id: SettingsGroupId): SettingsGroup {
  return GROUP_MAP.get(id) ?? SETTINGS_GROUPS[0]
}

export function searchSettingsTargets(query: string): SettingsTarget[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  return SETTINGS_TARGETS.filter((item) => {
    const group = settingsGroupById(item.group)
    const haystack = `${group.label} ${item.title} ${item.keywords}`.toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
}
