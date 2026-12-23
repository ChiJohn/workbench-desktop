import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Prefs, RegistryResult, TapdBoard, TapdStatus } from '../../../shared/types'
import { DEFAULT_GLOBAL_COMMAND_HOTKEY } from '../../../shared/commandWindow'
import {
  SETTINGS_GROUPS,
  searchSettingsTargets,
  settingsGroupById,
  type SettingsGroupId
} from '../../../shared/settingsCatalog'
import { ApiError, api, unwrap } from '../api'
import { qk, refreshTapdBoard, useHostTools, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { IconBranch, IconFolder, IconKeyboard, IconKnowledge, IconMultica, IconPlug } from './Icons'
import { MulticaSettings } from './MulticaSettings'
import { KnowledgeSettings } from './KnowledgeSettings'
import { LookupSettings } from './LookupSettings'
import { ReportSettings } from './ReportSettings'
import { ReposSettings } from './ReposSettings'

interface Props {
  prefs?: Prefs
  registry?: RegistryResult
  registryError?: Error | null
  tapdStatus?: TapdStatus
  apifoxStatus?: TapdStatus
  cnbStatus?: TapdStatus
  board?: TapdBoard
}

function GroupIcon({ id }: { id: SettingsGroupId }) {
  switch (id) {
    case 'general':
      return <IconFolder size={15} />
    case 'repos':
      return <IconBranch size={15} />
    case 'hotkeys':
      return <IconKeyboard size={15} />
    case 'integrations':
      return <IconPlug size={15} />
    case 'ai':
      return <IconMultica size={15} />
    case 'workflow':
      return <IconKnowledge size={15} />
  }
}

function TapdSettings({ status, board, disabled }: { status?: TapdStatus; board?: TapdBoard; disabled: string[] }) {
  const qc = useQueryClient()
  const save = useSavePrefs()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)

  const applyToken = async (value: string | null) => {
    setBusy(true)
    try {
      qc.setQueryData(qk.tapdStatus, await unwrap(api.tapd.setToken(value)))
      setToken('')
      toast.success(value ? 'TAPD 令牌已保存' : 'TAPD 令牌已清除')
      if (value) await refreshTapdBoard(qc, true)
      else qc.removeQueries({ queryKey: qk.tapdBoard })
    } catch (e) {
      toast.error(e, '保存令牌失败')
    }
    setBusy(false)
  }

  const toggleWorkspace = (id: string, enabled: boolean) => {
    const next = enabled ? disabled.filter((d) => d !== id) : [...disabled, id]
    save.mutate({ tapd: { disabledWorkspaces: next } }, { onSuccess: () => refreshTapdBoard(qc, false) })
  }

  return (
    <section className="card form">
      <h2>TAPD</h2>
      <p>
        令牌：{status?.hasToken ? '已配置' : '未配置'}
        {status?.source && <span className="muted">（{status.source}）</span>}
      </p>
      <label>
        <span>{status?.hasToken ? '替换令牌' : '访问令牌'}</span>
        <input
          className="mono"
          type="password"
          autoComplete="off"
          placeholder="TAPD 个人访问令牌"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <small>用系统加密存储，只在主进程使用；清除后不会再从 ~/.cursor/mcp.json 自动导入</small>
      </label>
      <div className="button-row">
        <button className="btn btn-primary" type="button" disabled={busy || !token.trim()} onClick={() => applyToken(token.trim())}>
          保存令牌
        </button>
        {status?.hasToken && (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => applyToken(null)}>
            清除
          </button>
        )}
      </div>
      {board && (
        <>
          <h3>参与的项目</h3>
          <div className="checkbox-list">
            {board.workspaces.map((w) => (
              <label key={w.id} className="checkbox">
                <input type="checkbox" checked={w.enabled} disabled={save.isPending} onChange={(e) => toggleWorkspace(w.id, e.target.checked)} />
                {w.name}
              </label>
            ))}
          </div>
          <small className="hint">取消勾选的项目不拉取、不通知</small>
        </>
      )}
    </section>
  )
}

function ApifoxSettings({ status }: { status?: TapdStatus }) {
  const qc = useQueryClient()
  const [token, setToken] = useState('')
  const [projectId, setProjectId] = useState('')
  const [busy, setBusy] = useState(false)

  const applyToken = async (value: string | null) => {
    setBusy(true)
    try {
      qc.setQueryData(qk.apifoxStatus, await unwrap(api.apifox.setToken(value)))
      setToken('')
      toast.success(value ? 'Apifox 令牌已保存' : 'Apifox 令牌已清除')
    } catch (e) {
      toast.error(e, '保存令牌失败')
    }
    setBusy(false)
  }

  const copySnippet = async () => {
    setBusy(true)
    try {
      const text = await unwrap(api.align.mcpSnippet(projectId))
      await navigator.clipboard.writeText(text)
      toast.success('已复制 MCP 配置', '请自己设置环境变量 APIFOX_ACCESS_TOKEN，再粘贴到 Cursor 的 mcp.json')
    } catch (e) {
      toast.error(e, '复制失败')
    }
    setBusy(false)
  }

  return (
    <section className="card form">
      <h2>Apifox</h2>
      <p>令牌：{status?.hasToken ? '已配置' : '未配置'}</p>
      <label>
        <span>{status?.hasToken ? '替换令牌' : '访问令牌'}</span>
        <input
          className="mono"
          type="password"
          autoComplete="off"
          placeholder="Apifox 开放 API 访问令牌"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <small>用系统加密存储，只在主进程拉取接口契约时使用。工具栏「接口」打开公司 Apifox，在某个接口页可以把它加到 Multica 任务。</small>
      </label>
      <div className="button-row">
        <button className="btn btn-primary" type="button" disabled={busy || !token.trim()} onClick={() => applyToken(token.trim())}>
          保存令牌
        </button>
        {status?.hasToken && (
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => applyToken(null)}>
            清除
          </button>
        )}
      </div>
      <label>
        <span>生成 Cursor MCP 配置</span>
        <input className="mono" placeholder="Apifox 项目号" value={projectId} onChange={(e) => setProjectId(e.target.value)} />
        <small>片段不含令牌。请自己设置 APIFOX_ACCESS_TOKEN，再粘贴到 Cursor 的 mcp.json。工作台不会改那个文件。</small>
      </label>
      <div className="button-row">
        <button className="btn" type="button" disabled={busy || !projectId.trim()} onClick={copySnippet}>
          复制配置
        </button>
      </div>
    </section>
  )
}

function QuickLinkSettings() {
  const openWorkspace = useUi((s) => s.openWorkspace)
  return (
    <section className="card">
      <h2>收藏</h2>
      <p className="hint">在顶栏「收藏」里添加、打开和管理工具网站。</p>
      <button className="btn btn-small" type="button" onClick={() => openWorkspace('bookmarks')}>
        打开收藏
      </button>
    </section>
  )
}

function CnbSettings({ status }: { status?: TapdStatus }) {
  const qc = useQueryClient()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)

  const applyToken = async (value: string | null) => {
    setBusy(true)
    try {
      qc.setQueryData(qk.cnbStatus, await unwrap(api.cnb.setToken(value)))
      qc.invalidateQueries({ queryKey: qk.cnbSummary })
      setToken('')
      toast.success(value ? 'CNB 令牌已保存' : 'CNB 令牌已清除')
    } catch (e) {
      toast.error(e, '保存令牌失败')
    }
    setBusy(false)
  }

  return (
    <section className="card form">
      <h2>CNB</h2>
      <p>令牌：{status?.hasToken ? '已配置' : '未配置'}</p>
      <label>
        <span>{status?.hasToken ? '替换令牌' : '访问令牌'}</span>
        <input
          className="mono"
          type="password"
          autoComplete="off"
          placeholder="CNB 个人访问令牌"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <small>读取记录需要构建历史只读权限。触发构建还需要 repo-cnb-trigger:rw，并且事件必须是 api_trigger。页面按钮 web_trigger 不能从这里触发。令牌加密保存，只在主进程使用</small>
      </label>
      <div className="button-row">
        <button className="btn btn-primary" disabled={busy || !token.trim()} onClick={() => void applyToken(token)}>
          保存令牌
        </button>
        {status?.hasToken && (
          <button className="btn" disabled={busy} onClick={() => void applyToken(null)}>
            清除
          </button>
        )}
      </div>
    </section>
  )
}

export function Settings({ prefs, registry, registryError, tapdStatus, apifoxStatus, cnbStatus, board }: Props) {
  const qc = useQueryClient()
  const save = useSavePrefs()
  const settingsTarget = useUi((s) => s.settingsTarget)
  const openSettings = useUi((s) => s.openSettings)
  const clearSettingsTarget = useUi((s) => s.clearSettingsTarget)
  const [form, setForm] = useState<Prefs | null>(prefs ?? null)
  const [activeGroup, setActiveGroup] = useState<SettingsGroupId>(() => settingsTarget?.group ?? 'general')
  const [settingsQuery, setSettingsQuery] = useState('')
  const [initing, setIniting] = useState(false)
  const pageRef = useRef<HTMLDivElement>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const highlightedElRef = useRef<HTMLElement | null>(null)
  const tools = useHostTools(true)
  const needsVault = registryError instanceof ApiError && registryError.code === 'MAP_NOT_FOUND'
  const missingToolsCount = tools.data ? tools.data.filter((tool) => !tool.ok).length : 0
  const configuredIntegrations = [tapdStatus?.hasToken, apifoxStatus?.hasToken, cnbStatus?.hasToken].filter(Boolean).length

  useEffect(() => {
    if (prefs && !form) setForm(prefs)
  }, [prefs, form])

  useEffect(() => {
    if (settingsTarget && activeGroup !== settingsTarget.group) {
      setActiveGroup(settingsTarget.group)
    }
  }, [settingsTarget, activeGroup])

  useEffect(() => {
    if (!form || !settingsTarget || activeGroup !== settingsTarget.group) return
    const { elementId } = settingsTarget
    const frame = window.requestAnimationFrame(() => {
      const root = pageRef.current
      if (!root) return
      if (elementId) {
        const target = root.querySelector<HTMLElement>(`#${elementId}`)
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' })
          const focusTarget = target.matches('button, input, select, textarea')
            ? target
            : target.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea, button') ?? target
          focusTarget?.focus({ preventScroll: true })
          if (highlightedElRef.current) highlightedElRef.current.classList.remove('settings-jump-highlight')
          if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current)
          target.classList.remove('settings-jump-highlight')
          void target.offsetWidth
          target.classList.add('settings-jump-highlight')
          highlightedElRef.current = target
          highlightTimerRef.current = window.setTimeout(() => {
            target.classList.remove('settings-jump-highlight')
            if (highlightedElRef.current === target) highlightedElRef.current = null
            highlightTimerRef.current = null
          }, 1500)
        }
      } else {
        root.querySelector<HTMLElement>('.settings-group-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      clearSettingsTarget()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [form, settingsTarget, activeGroup, clearSettingsTarget])

  useEffect(
    () => () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current)
    },
    []
  )

  if (!form) return <div className="page hint">加载设置…</div>

  const hasQuery = settingsQuery.trim().length > 0
  const matches = hasQuery ? searchSettingsTargets(settingsQuery) : []
  const currentGroup = settingsGroupById(activeGroup)
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => setForm({ ...form, [key]: value })

  const pick = async () => {
    try {
      const path = await unwrap(api.app.pickFolder(form.vaultPath))
      if (path) set('vaultPath', path)
    } catch (e) {
      toast.error(e, '选择文件夹失败')
    }
  }

  const pickRoot = async () => {
    try {
      const path = await unwrap(api.app.pickFolder(form.codeRoot))
      if (path) set('codeRoot', path)
    } catch (e) {
      toast.error(e, '选择文件夹失败')
    }
  }

  const init = async () => {
    const path = form.vaultPath.trim()
    if (!window.confirm(`在 ${path} 初始化 vault？\n会创建工作台需要的目录和文件，已有文件不会被覆盖，并把 vault 路径切到这里。`)) return
    setIniting(true)
    try {
      const r = await unwrap(api.vault.init(path))
      qc.setQueryData(qk.prefs, { ...form, vaultPath: r.path })
      setForm({ ...form, vaultPath: r.path })
      await qc.invalidateQueries({ queryKey: qk.prefs })
      toast.success(
        r.created.length ? `已初始化，新建 ${r.created.length} 项` : '目录都已存在，没有新建',
        [r.created.length ? `新建：${r.created.join('、')}` : '', r.skipped.length ? `已存在：${r.skipped.join('、')}` : ''].filter(Boolean).join('\n')
      )
    } catch (e) {
      toast.error(e, '初始化失败')
    }
    setIniting(false)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      {
        vaultPath: form.vaultPath.trim(),
        codeRoot: form.codeRoot?.trim() ?? '',
        hotkey: form.hotkey.trim(),
        commandHotkey: form.commandHotkey?.trim() ?? '',
        globalCommandHotkey: (form.globalCommandHotkey ?? DEFAULT_GLOBAL_COMMAND_HOTKEY).trim(),
        vaultSearchHotkey: form.vaultSearchHotkey?.trim() ?? '',
        todoHotkey: form.todoHotkey?.trim() ?? '',
        assistantHotkey: form.assistantHotkey?.trim() ?? '',
        terminal: form.terminal,
        autoLaunch: Boolean(form.autoLaunch),
        wechatDevtoolsCli: form.wechatDevtoolsCli?.trim() || undefined,
        wechatDevtoolsToken: form.wechatDevtoolsToken?.trim() || undefined
      },
      { onSuccess: () => toast.success('设置已保存（已自动同步备份至 Vault）') }
    )
  }

  const restoreFromVault = async () => {
    if (
      !window.confirm(
        '从当前 Vault（.workbench/prefs-backup.json）恢复偏好配置？\n将恢复项目置顶、常用脚本、TAPD/Multica 映射和收藏入口，不影响本机已保存的加密令牌。'
      )
    ) {
      return
    }
    try {
      const next = await unwrap(api.settings.restoreFromVault())
      qc.setQueryData(qk.prefs, next)
      setForm(next)
      toast.success('已从 Vault 恢复偏好配置')
    } catch (e) {
      toast.error(e, '恢复配置失败')
    }
  }

  const navBadge = (groupId: SettingsGroupId) => {
    if (groupId === 'general' && (needsVault || missingToolsCount > 0)) {
      return <span className="settings-nav-dot" title="需要关注" aria-hidden="true" />
    }
    if (groupId === 'integrations') {
      return <span className="settings-nav-meta tnum">{configuredIntegrations}/3</span>
    }
    return null
  }

  return (
    <div ref={pageRef} className="page settings-page">
      <div className="page-header settings-header">
        <div>
          <h1>设置</h1>
        </div>
        <div className="settings-search">
          <input
            type="search"
            aria-label="搜索设置"
            placeholder="搜索设置，例如 快捷键、worktree、TAPD、备份"
            value={settingsQuery}
            onChange={(event) => setSettingsQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && matches.length > 0) {
                event.preventDefault()
                openSettings({ group: matches[0].group, elementId: matches[0].id })
              } else if (event.key === 'Escape' && settingsQuery) {
                event.preventDefault()
                setSettingsQuery('')
              }
            }}
          />
        </div>
      </div>

      {hasQuery && (
        <div className="settings-search-results" aria-label="设置搜索结果">
          {matches.length === 0 ? (
            <span className="hint" role="status">没有匹配的设置。</span>
          ) : (
            matches.map((item) => {
              const group = settingsGroupById(item.group)
              return (
                <button
                  key={item.id}
                  type="button"
                  className="btn btn-small settings-search-chip"
                  onClick={() => openSettings({ group: item.group, elementId: item.id })}
                >
                  <span className="settings-search-chip-group">{group.label}</span>
                  <span>{item.title}</span>
                </button>
              )
            })
          )}
        </div>
      )}

      <div className="settings-layout">
        <aside className="settings-nav" aria-label="设置分组">
          <button
            type="button"
            className="btn btn-ghost settings-back-btn"
            onClick={() => useUi.getState().closeSettings()}
          >
            ← 返回工作台
          </button>
          <div className="settings-nav-list" role="tablist" aria-orientation="vertical">
            {SETTINGS_GROUPS.map((group) => {
              const active = group.id === activeGroup
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`settings-nav-item${active ? ' active' : ''}`}
                  onClick={() => setActiveGroup(group.id)}
                >
                  <span className="settings-nav-icon"><GroupIcon id={group.id} /></span>
                  <span className="settings-nav-label">{group.label}</span>
                  {navBadge(group.id)}
                </button>
              )
            })}
          </div>
          <p className="settings-nav-tip hint">
            提示：按 <kbd className="mono">Ctrl+P</kbd> 搜索「快捷键」「worktree」等可直接跳到对应配置。
          </p>
        </aside>

        <div className="settings-content" role="tabpanel">
          <div className="settings-group-head">
            <h2>{currentGroup.label}</h2>
            <p className="hint">{currentGroup.description}</p>
          </div>

          {activeGroup === 'general' && (
            <>
              {needsVault && (
                <p className="hint">笔记目录还不存在，或里面还没有工作台的项目.md。确认下面的路径后，点「初始化 vault」。</p>
              )}
              {tools.data && tools.data.some((tool) => !tool.ok) && (
                <section className="card">
                  <h2>本机还缺这些工具</h2>
                  {tools.data
                    .filter((tool) => !tool.ok)
                    .map((tool) => (
                      <p key={tool.id}>
                        {tool.label}
                        <small className="hint"> {tool.hint}</small>
                      </p>
                    ))}
                  <small className="hint">这些要装在这台电脑上，安装包里不带。</small>
                </section>
              )}
              <form className="card form" onSubmit={submit}>
                <h2>路径与运行环境</h2>
                <label id="settings-vault">
                  <span>Obsidian vault 路径</span>
                  <div className="knowledge-row">
                    <input className="mono" value={form.vaultPath} onChange={(e) => set('vaultPath', e.target.value)} />
                    <button className="btn" type="button" disabled={initing} onClick={() => void pick()}>
                      选择…
                    </button>
                    <button className="btn" type="button" disabled={initing || !form.vaultPath.trim()} onClick={() => void init()}>
                      {initing ? '初始化中…' : '初始化 vault'}
                    </button>
                  </div>
                  <small>从 vault 的项目.md 读取项目列表。「初始化 vault」会建好工作台需要的目录、项目.md 和汇报模板，已有文件不会被覆盖</small>
                </label>
                <label id="settings-code-root">
                  <span>代码根目录</span>
                  <div className="knowledge-row">
                    <input
                      className="mono"
                      value={form.codeRoot ?? ''}
                      placeholder="D:\job\code"
                      onChange={(e) => set('codeRoot', e.target.value)}
                    />
                    <button className="btn" type="button" onClick={() => void pickRoot()}>
                      选择…
                    </button>
                  </div>
                  <small>克隆远程仓库时，默认放在这个目录下。本机有 D:\job\code 时会自动用它</small>
                </label>
                <div id="settings-terminal" className="settings-field-group">
                  <label>
                    <span>终端</span>
                    <select value={form.terminal} onChange={(e) => set('terminal', e.target.value as Prefs['terminal'])}>
                      <option value="wt">Windows Terminal</option>
                      <option value="powershell">PowerShell</option>
                    </select>
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(form.autoLaunch)}
                      onChange={(e) => set('autoLaunch', e.target.checked)}
                    />
                    开机自动启动并静默驻留系统托盘
                  </label>
                </div>
                <div id="settings-wechat" className="settings-field-group">
                  <label>
                    <span>微信开发者工具 cli.bat</span>
                    <input
                      className="mono"
                      placeholder="例如 D:\Program Files\微信web开发者工具\cli.bat"
                      value={form.wechatDevtoolsCli ?? ''}
                      onChange={(e) => set('wechatDevtoolsCli', e.target.value)}
                    />
                    <small>预览 / 上传前需要在开发者工具「设置 → 安全设置」中开启服务端口，并保持登录</small>
                  </label>
                  <label>
                    <span>开发者工具 CLI 令牌（可选）</span>
                    <input
                      className="mono"
                      type="password"
                      autoComplete="off"
                      value={form.wechatDevtoolsToken ?? ''}
                      onChange={(e) => set('wechatDevtoolsToken', e.target.value)}
                    />
                    <small>安全设置中开启了 CLI 访问令牌时填写，通过环境变量传给 cli.bat</small>
                  </label>
                </div>
                <div className="button-row">
                  <button className="btn btn-primary" type="submit" disabled={save.isPending}>
                    {save.isPending ? '保存中…' : '保存'}
                  </button>
                  <button id="settings-restore" className="btn" type="button" disabled={save.isPending} onClick={() => void restoreFromVault()}>
                    从 Vault 恢复偏好配置
                  </button>
                </div>
              </form>

              <div id="settings-links"><QuickLinkSettings /></div>

              <section className="card" id="settings-repos" tabIndex={-1}>
                <h2>仓库映射</h2>
                {registryError ? (
                  <p className="error-text">{registryError.message}</p>
                ) : registry ? (
                  <>
                    <p className="mono hint">{registry.sourcePath}</p>
                    <p>
                      已解析 {registry.projects.length} 个项目，其中 {registry.projects.filter((p) => !p.available).length}{' '}
                      个不可用。
                    </p>
                    {registry.skipped.length > 0 && (
                      <table className="table compact">
                        <thead>
                          <tr>
                            <th>行号</th>
                            <th>原因</th>
                            <th>内容</th>
                          </tr>
                        </thead>
                        <tbody>
                          {registry.skipped.map((s) => (
                            <tr key={`${s.line}-${s.reason}`}>
                              <td className="num">{s.line}</td>
                              <td>{s.reason}</td>
                              <td className="mono ellipsis" title={s.raw}>
                                {s.raw}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                ) : (
                  <p className="hint">加载中…</p>
                )}
              </section>
            </>
          )}

          {activeGroup === 'repos' && (
            <ReposSettings projects={registry?.projects ?? []} prefs={prefs} />
          )}

          {activeGroup === 'hotkeys' && (
            <form className="card form" onSubmit={submit}>
              <h2>快捷键绑定</h2>
              <label id="settings-window-hotkey">
                <span>唤起窗口</span>
                <input className="mono" value={form.hotkey} onChange={(e) => set('hotkey', e.target.value)} />
                <small>全局快捷键，再次按下隐藏到托盘。例如 CommandOrControl+Alt+W</small>
              </label>
              <label id="settings-command-hotkey">
                <span>命令面板</span>
                <input
                  className="mono"
                  value={form.commandHotkey ?? 'CommandOrControl+P'}
                  placeholder="CommandOrControl+P"
                  onChange={(e) => set('commandHotkey', e.target.value)}
                />
                <small>窗口内快捷键，打开项目、任务、设置和动作的搜索面板。默认 Ctrl+P，只在工作台聚焦时生效，留空则关闭</small>
              </label>
              <label id="settings-global-search">
                <span>全局命令搜索</span>
                <input
                  className="mono"
                  value={form.globalCommandHotkey ?? DEFAULT_GLOBAL_COMMAND_HOTKEY}
                  placeholder={DEFAULT_GLOBAL_COMMAND_HOTKEY}
                  onChange={(e) => set('globalCommandHotkey', e.target.value)}
                />
                <small>默认 Ctrl+Alt+空格，只弹出搜索浮窗，不唤起主窗口。留空则关闭。</small>
              </label>
              <label id="settings-vault-hotkey">
                <span>Vault 搜索</span>
                <input
                  className="mono"
                  value={form.vaultSearchHotkey ?? ''}
                  placeholder="CommandOrControl+Shift+K"
                  onChange={(e) => set('vaultSearchHotkey', e.target.value)}
                />
                <small>全局快捷键，按下后唤起窗口并打开 vault 快速搜索。留空则关闭</small>
              </label>
              <label id="settings-todo-hotkey">
                <span>新建待办</span>
                <input
                  className="mono"
                  value={form.todoHotkey ?? 'CommandOrControl+Alt+T'}
                  placeholder="CommandOrControl+Alt+T"
                  onChange={(e) => set('todoHotkey', e.target.value)}
                />
                <small>全局快捷键，唤起窗口并打开待办输入框。默认 Ctrl+Alt+T，留空则关闭</small>
              </label>
              <label id="settings-assistant-hotkey">
                <span>唤起助手</span>
                <input
                  className="mono"
                  value={form.assistantHotkey ?? 'CommandOrControl+Alt+A'}
                  placeholder="CommandOrControl+Alt+A"
                  onChange={(e) => set('assistantHotkey', e.target.value)}
                />
                <small>全局快捷键，唤起窗口并打开 AI 助手输入框。默认 Ctrl+Alt+A，留空则关闭</small>
              </label>
              <div className="button-row">
                <button className="btn btn-primary" type="submit" disabled={save.isPending}>
                  {save.isPending ? '保存中…' : '保存快捷键'}
                </button>
              </div>
            </form>
          )}

          {activeGroup === 'integrations' && (
            <>
              <div id="settings-tapd"><TapdSettings status={tapdStatus} board={board} disabled={prefs?.tapd?.disabledWorkspaces ?? []} /></div>
              <div id="settings-apifox"><ApifoxSettings status={apifoxStatus} /></div>
              <div id="settings-cnb"><CnbSettings status={cnbStatus} /></div>
            </>
          )}

          {activeGroup === 'ai' && (
            <div id="settings-multica">
              <MulticaSettings prefs={prefs?.multica ?? {}} projects={registry?.projects ?? []} />
            </div>
          )}

          {activeGroup === 'workflow' && (
            <>
              <div id="settings-report"><ReportSettings prefs={prefs?.report ?? {}} /></div>
              <div id="settings-knowledge"><KnowledgeSettings prefs={prefs?.knowledge ?? {}} /></div>
              <div id="settings-lookup"><LookupSettings prefs={prefs?.lookup ?? {}} /></div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
