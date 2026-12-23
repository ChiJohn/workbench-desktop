import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { commandQueryRank, matchesCommandQuery } from '../../../core/command/commandQuery'
import { dirsMatch } from '../../../shared/aiTerminal'
import { pickWorktree } from '../../../core/git/worktrees'
import { DEFAULT_COMMAND_HOTKEY, matchAccelerator } from '../../../shared/accelerator'
import { needsMainWindow, type CommandDestination } from '../../../shared/commandWindow'
import { multicaIssuePage, normalizeMulticaWebUrl } from '../../../shared/multicaWeb'
import { DEFAULT_QUICK_LINKS } from '../../../shared/quickLinks'
import { recentWorkKey } from '../../../shared/recentWork'
import { SETTINGS_GROUPS, SETTINGS_TARGETS, settingsGroupById } from '../../../shared/settingsCatalog'
import type { Prefs, Project, TapdItem } from '../../../shared/types'
import { api, unwrap } from '../api'
import { TYPE_LABELS } from '../format'
import { openRecentWork, recentWorkLabel, RECENT_GROUP_LABELS } from '../recentWork'
import { openWith, selectWorktree, startScript, useMulticaPageUrl, useMulticaWebIssues, useWorktrees } from '../queries'
import { ISSUE_STATUS_LABELS } from './AgentsPage'
import { useRuns } from '../stores/runs'
import { useRecentWork } from '../stores/recentWork'
import { useShells } from '../stores/shells'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { ensureTerminal } from '../terminals'
import { requestChat, requestNewTask } from './MainStage'
import { KIND_LABELS } from './TasksPage'
import { useCommandWindow } from './useCommandWindow'

interface CommandEntry {
  id: string
  group: string
  title: string
  subtitle?: string
  hint?: string
  keywords: string
  destination?: CommandDestination
  searchOnly?: boolean
  run(ctrlKey?: boolean): void
}

interface Props {
  projects: Project[]
  prefs?: Prefs
  tapdItems?: TapdItem[]
}

export function CommandPalette({ projects, prefs, tapdItems }: Props) {
  const open = useUi((s) => s.commandOpen)
  const setOpen = useUi((s) => s.setCommandOpen)
  const projectId = useUi((s) => s.projectId)
  const worktrees = useWorktrees(projectId, open)
  const qc = useQueryClient()
  const focusProject = useUi((s) => s.focusProject)
  const openWorkspace = useUi((s) => s.openWorkspace)
  const openApifox = useUi((s) => s.openApifox)
  const showOverview = useUi((s) => s.showOverview)
  const openSettings = useUi((s) => s.openSettings)
  const sessions = useRuns((s) => s.sessions)
  const recent = useRecentWork((s) => s.items)
  const pageUrl = useMulticaPageUrl()
  const multicaIssues = useMulticaWebIssues(pageUrl)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const reset = useCallback(() => {
    setQuery('')
    setActiveIndex(0)
  }, [])
  const float = useCommandWindow(open, setOpen, reset)
  const localTasks = useQuery({
    queryKey: ['commandLocalTasks'],
    queryFn: () => unwrap(api.localTask.list()),
    enabled: open,
    staleTime: 0,
    retry: false
  })
  const todos = useQuery({
    queryKey: ['commandTodos', prefs?.vaultPath],
    queryFn: () => unwrap(api.todo.list()),
    enabled: open && Boolean(prefs?.vaultPath),
    staleTime: 0,
    retry: false
  })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const chord = prefs?.commandHotkey ?? DEFAULT_COMMAND_HOTKEY
      if (!e.repeat && matchAccelerator(chord, e)) {
        e.preventDefault()
        setOpen(!useUi.getState().commandOpen)
      } else if (e.key === 'Escape' && useUi.getState().commandOpen) {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [prefs?.commandHotkey, setOpen])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIndex(0)
    }
  }, [open])

  const entries = useMemo<CommandEntry[]>(() => {
    const list: CommandEntry[] = []

    // 1. 项目（置顶优先）
    const sortedProjects = [
      ...projects.filter((p) => prefs?.repos[p.id]?.pinned),
      ...projects.filter((p) => !prefs?.repos[p.id]?.pinned)
    ]
    for (const p of sortedProjects) {
      const opener = prefs?.repos[p.id]?.defaultOpener ?? 'cursor'
      list.push({
        id: `proj:${p.id}`,
        group: '项目',
        title: `${prefs?.repos[p.id]?.pinned ? '★ ' : ''}${p.name}`,
        subtitle: `${TYPE_LABELS[p.type]} · ${p.repoPath}`,
        hint: 'Enter 详情 / Ctrl+Enter 打开',
        destination: p.available ? 'project-shortcut' : undefined,
        keywords: `${p.name} ${p.repoPath} ${TYPE_LABELS[p.type]} ${p.note}`.toLowerCase(),
        run: (ctrlKey) => {
          if (ctrlKey && p.available) void openWith(p.id, opener)
          else focusProject(p.id)
        }
      })
    }

    // 2. 运行中与常用脚本
    const runningSet = new Set<string>()
    for (const s of Object.values(sessions)) {
      if (s.status !== 'running') continue
      const proj = projects.find((p) => p.id === s.projectId)
      const pName = proj?.name ?? s.projectId
      runningSet.add(`${s.projectId}::${s.script}`)
      list.push({
        id: `run:${s.runId}`,
        group: '运行中脚本',
        title: `▶ ${pName} : ${s.script}`,
        subtitle: '点击查看底部运行日志',
        hint: '查看日志',
        keywords: `script 脚本 运行 ${pName} ${s.script}`.toLowerCase(),
        run: () => {
          useRuns.getState().setActive(s.runId)
          useUi.getState().setLogTab({ kind: 'run', id: s.runId })
          useUi.getState().setLogOpen(true)
        }
      })
    }

    for (const p of sortedProjects) {
      if (!p.available) continue
      const favs = prefs?.repos[p.id]?.favoriteScripts ?? []
      for (const script of favs) {
        if (runningSet.has(`${p.id}::${script}`)) continue
        list.push({
          id: `fav:${p.id}:${script}`,
          group: '常用脚本',
          title: `★ ${p.name} : ${script}`,
          subtitle: p.repoPath,
          hint: '启动脚本',
          keywords: `script 脚本 常用 ${p.name} ${script}`.toLowerCase(),
          run: () => void startScript(p.id, script)
        })
      }
    }

    // 3. 页面与动作
    const navs: { id: string; title: string; kw: string; hint?: string; act: () => void }[] = [
      { id: 'act:new-task', title: '动作：新建任务', kw: 'new task 新建 任务 创建', hint: 'Ctrl+N', act: () => requestNewTask() },
      { id: 'act:new-chat', title: '动作：新建聊天', kw: 'chat agent 聊天 对话 ai', hint: 'Ctrl+Shift+T', act: () => requestChat() },
      { id: 'nav:overview', title: '前往：总览', kw: 'overview 总览 首页', act: () => showOverview() },
      { id: 'nav:tasks', title: '前往：任务中心（TAPD）', kw: 'tasks tapd 任务 需求 缺陷', act: () => openWorkspace('tasks') },
      { id: 'nav:multica', title: '前往：Multica', kw: 'multica 面板 网页 docker localhost 云端 智能体 审核', act: () => openWorkspace('multica') },
      { id: 'nav:apifox', title: '前往：接口（Apifox）', kw: 'apifox 接口 文档 evertro', act: () => openApifox() },
      { id: 'nav:reports', title: '前往：汇报（日报 / 周报 / 月报）', kw: 'reports 汇报 日报 周报 月报', act: () => openWorkspace('reports') },
      { id: 'nav:knowledge', title: '前往：知识与收件箱', kw: 'knowledge 知识 问答 搜索 收件 图谱', act: () => openWorkspace('knowledge') },
      { id: 'nav:bookmarks', title: '前往：收藏书签', kw: 'bookmarks 收藏 书签 链接', act: () => openWorkspace('bookmarks') },
      { id: 'nav:settings', title: '前往：设置', kw: 'settings 设置 配置', act: () => openSettings() },
      {
        id: 'act:vault-search',
        title: '动作：搜索 Vault',
        kw: 'vault obsidian 知识 笔记 搜索',
        act: () => useUi.getState().setVaultSearchOpen(true)
      },
      {
        id: 'act:new-project',
        title: '动作：新增或克隆项目',
        kw: 'add clone 新增 克隆 项目',
        act: () => useUi.getState().openProjectEditor({ mode: 'add' })
      },
      {
        id: 'act:new-shell',
        title: '动作：打开底部终端',
        kw: 'terminal shell 终端 命令行',
        act: async () => {
          const targetProjectId = useUi.getState().projectId
          try {
            const session = await unwrap(api.shell.open(targetProjectId, 120, 24))
            ensureTerminal(session.id, true)
            useShells.getState().upsert(session)
            useUi.getState().setLogTab({ kind: 'shell', id: session.id })
            useUi.getState().setLogOpen(true)
          } catch (e) {
            toast.error(e, '打开终端失败')
          }
        }
      }
    ]
    for (const n of navs) {
      list.push({
        id: n.id,
        group: '导航与动作',
        title: n.title,
        hint: n.hint,
        keywords: `${n.title} ${n.kw}`.toLowerCase(),
        run: () => void n.act()
      })
    }

    // 3.5 设置分组与具体设置项（输入关键词时命中，可直接跳转到对应分组和字段）
    for (const group of SETTINGS_GROUPS) {
      list.push({
        id: `settings-group:${group.id}`,
        group: '设置',
        title: `设置：${group.label}`,
        subtitle: group.description,
        hint: '打开分组',
        searchOnly: true,
        keywords: `settings 设置 配置 ${group.label} ${group.description} ${group.keywords}`.toLowerCase(),
        run: () => openSettings({ group: group.id })
      })
    }
    for (const target of SETTINGS_TARGETS) {
      const group = settingsGroupById(target.group)
      list.push({
        id: `settings-item:${target.id}`,
        group: '设置',
        title: `设置：${target.title}`,
        subtitle: group.label,
        hint: '定位设置',
        searchOnly: true,
        keywords: `settings 设置 配置 ${group.label} ${target.title} ${target.keywords}`.toLowerCase(),
        run: () => openSettings({ group: target.group, elementId: target.id })
      })
    }

    // 4. 收藏书签
    const links = prefs?.quickLinks ?? DEFAULT_QUICK_LINKS
    for (const link of links) {
      list.push({
        id: `link:${link.url}`,
        group: '收藏链接',
        title: `${link.name} ↗`,
        subtitle: link.url,
        hint: '打开网页',
        destination: 'external',
        keywords: `bookmark 书签 链接 ${link.name} ${link.url}`.toLowerCase(),
        run: () => void api.app.openExternal(link.url)
      })
    }

    // 5. Multica 任务。编号写入关键字，297 可以命中 JINB-297。
    for (const issue of multicaIssues.data ?? []) {
      const status = ISSUE_STATUS_LABELS[issue.status] ?? issue.status
      list.push({
        id: `multica:${issue.id}`,
        group: 'Multica 任务',
        title: `${issue.identifier} ${issue.title}`,
        subtitle: [status, issue.projectTitle, issue.assigneeName].filter(Boolean).join(' · '),
        hint: '打开任务',
        keywords: `multica ${issue.identifier} ${issue.title} ${issue.projectTitle ?? ''} ${status} ${issue.assigneeName ?? ''}`.toLowerCase(),
        run: () => {
          const state = useUi.getState()
          const base = state.multicaUrl || normalizeMulticaWebUrl(prefs?.multica?.webUrl)
          state.openIssue(issue.identifier, multicaIssuePage(base, issue.identifier))
        }
      })
    }

    // 6. TAPD 单子
    for (const item of tapdItems ?? []) {
      list.push({
        id: `tapd:${item.key}`,
        group: 'TAPD 任务',
        title: `[${KIND_LABELS[item.kind]}] ${item.title}`,
        subtitle: `${item.workspaceName} · ${item.statusLabel}`,
        hint: '查看单子',
        keywords: `tapd ${KIND_LABELS[item.kind]} ${item.id} ${item.title} ${item.workspaceName} ${item.statusLabel}`.toLowerCase(),
        run: () => {
          useUi.getState().setTaskKey(item.key)
          openWorkspace('tasks')
        }
      })
    }

    for (const item of localTasks.data ?? []) {
      list.push({
        id: `local-task:${item.id}`,
        group: '自建任务',
        title: item.title,
        subtitle: item.note || item.issue || undefined,
        keywords: `自建任务 ${item.title} ${item.note} ${item.issue ?? ''}`.toLowerCase(),
        run: () => useUi.getState().openLocalTask(item.id)
      })
    }

    for (const item of todos.data ?? []) {
      list.push({
        id: `todo:${item.id}`,
        group: '待办',
        title: item.text,
        subtitle: item.done ? '已完成' : item.issue ?? undefined,
        keywords: `待办 todo ${item.text} ${item.issue ?? ''}`.toLowerCase(),
        run: () => useUi.getState().focusTodo(item.id)
      })
    }

    const project = projects.find((item) => item.id === projectId)
    const trees = worktrees.data ?? []
    if (project && trees.length > 1) {
      const active = pickWorktree(project.repoPath, prefs?.repos[project.id]?.worktreePath, trees)
      const main = trees.find((tree) => dirsMatch(tree.path, project.repoPath))?.path ?? trees[0]?.path
      for (const tree of trees) {
        const current = dirsMatch(tree.path, active)
        const name = tree.path.split(/[\\/]/).filter(Boolean).at(-1) ?? tree.path
        list.push({
          id: `wt:${tree.path}`,
          group: '工作树',
          title: `${project.name} · ${name} · ${tree.branch ?? '游离头'}`,
          subtitle: tree.path,
          hint: current ? '当前' : '切换',
          keywords: `worktree 工作树 ${project.name} ${name} ${tree.branch ?? ''} ${tree.path}`.toLowerCase(),
          run: () => {
            if (current) return
            void selectWorktree(qc, project.id, main && dirsMatch(tree.path, main) ? null : tree.path).catch((error) =>
              toast.error(error, '切换工作树失败')
            )
          }
        })
      }
    }

    return list
  }, [projects, prefs, tapdItems, multicaIssues.data, sessions, focusProject, openWorkspace, openApifox, showOverview, openSettings, projectId, worktrees.data, localTasks.data, todos.data, qc])

  const filtered = useMemo(() => {
    const terms = query.trim()
    if (!terms) {
      const recentEntries: CommandEntry[] = []
      const represented = new Set<string>()
      for (const item of recent) {
        const existingId = item.kind === 'project' ? `proj:${item.id}` : item.kind === 'tapd' ? `tapd:${item.id}` : null
        const existing = existingId ? entries.find((entry) => entry.id === existingId) : undefined
        if (item.kind === 'project' && !existing) continue
        if (existingId) represented.add(existingId)
        recentEntries.push({
          id: `recent:${recentWorkKey(item)}`,
          group: '继续工作',
          title: recentWorkLabel(item),
          subtitle: item.kind === 'multica' ? `Multica · ${item.id} · ${new URL(item.url).host}` : RECENT_GROUP_LABELS[item.kind],
          hint: item.kind === 'project' ? existing?.hint : '继续',
          destination: existing?.destination,
          keywords: '',
          run: (ctrlKey) => {
            if (ctrlKey && item.kind === 'project' && existing) existing.run(ctrlKey)
            else openRecentWork(item)
          }
        })
        if (recentEntries.length === 6) break
      }
      return [...recentEntries, ...entries.filter((entry) => !entry.searchOnly && !represented.has(entry.id))].slice(0, 40)
    }
    return entries
      .filter((entry) => matchesCommandQuery(entry.keywords, terms))
      .sort((a, b) => commandQueryRank(b.keywords, terms) - commandQueryRank(a.keywords, terms))
      .slice(0, 50)
  }, [entries, query, recent])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    const container = listRef.current
    if (!container) return
    const activeEl = container.querySelector<HTMLElement>('[data-active="true"]')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  if (!open) return null

  const execute = (entry: CommandEntry | undefined, ctrlKey?: boolean) => {
    if (!entry) return
    const reveal = float.host && needsMainWindow(entry.destination, ctrlKey)
    float.dismiss()
    if (reveal) void unwrap(api.commandWindow.revealMain()).catch((error) => toast.error(error, '无法唤起工作台'))
    entry.run(ctrlKey)
  }

  const panel = (
    <div className={float.host ? 'cmdk-float' : 'modal-mask cmdk-mask'} onMouseDown={(e) => e.target === e.currentTarget && float.dismiss()}>
      <div
        className="cmdk-dialog"
        role="dialog"
        aria-label="工作台搜索"
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          float.dismiss()
        }}
      >
        <div className="cmdk-input-wrap">
          <input
            autoFocus
            aria-label="搜索项目、任务和命令"
            className="cmdk-input"
            value={query}
            placeholder="搜索项目、任务、待办、脚本、设置或页面…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                execute(filtered[activeIndex], e.ctrlKey || e.metaKey)
              }
            }}
          />
          <span className="cmdk-kbd mono">ESC</span>
        </div>
        <div ref={listRef} className="cmdk-list">
          {filtered.length === 0 ? (
            <div className="cmdk-empty muted">没有匹配的结果</div>
          ) : (
            filtered.map((item, idx) => {
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null
              const active = idx === activeIndex
              return (
                <div key={item.id}>
                  {item.group !== prevGroup && <div className="cmdk-group">{item.group}</div>}
                  <div
                    data-active={active}
                    className={`cmdk-item${active ? ' active' : ''}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={(e) => execute(item, e.ctrlKey || e.metaKey)}
                  >
                    <div className="cmdk-item-main">
                      <span className="cmdk-item-title">{item.title}</span>
                      {item.subtitle && <span className="cmdk-item-sub muted">{item.subtitle}</span>}
                    </div>
                    {item.hint && <span className="cmdk-item-hint muted">{item.hint}</span>}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
  return float.host ? createPortal(panel, float.host) : panel
}
