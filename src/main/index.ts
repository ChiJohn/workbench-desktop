import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, screen, shell } from 'electron'
import { join } from 'node:path'
import { DEFAULT_ASSISTANT_HOTKEY, DEFAULT_TODO_HOTKEY } from '../shared/accelerator'
import { Channels, Events } from '../shared/ipc'
import { commandWindowBounds, COMMAND_WINDOW_NAME, DEFAULT_GLOBAL_COMMAND_HOTKEY } from '../shared/commandWindow'
import { isCompanyApifoxUrl } from '../shared/apifoxWeb'
import { isEmbeddableMulticaUrl, isExternalAuthUrl, isMulticaAppPage, multicaIssueKeyFromUrl, multicaPanelUrl, multicaProjectIdFromUrl } from '../shared/multicaWeb'
import { REPORT_KIND_LABELS } from '../shared/reportPeriod'
import type { ReportKind, TapdItem } from '../shared/types'
import { resolveCliPath } from '../core/multica/multicaCli'
import { AppError, wrap } from '../core/result'
import { HotkeyManager } from './hotkey'
import { createAppIcon } from './icon'
import { LocalDaemonKeeper } from './localDaemon'
import { registerIpc } from './ipc'
import { ReportController } from './report'
import { KnowledgeController } from './knowledge'
import { ProjectAdmin } from '../core/registry/projectAdmin'
import { RepoClone } from '../core/registry/repoClone'
import { ReportReminder } from './reportReminder'
import { LookupSchedule } from './lookupSchedule'
import { writeProjectLookup } from '../core/lookup/scanRepo'
import { createServices, ensureWechatCli } from './services'
import { TapdPoller } from './tapdPoller'
import { createTray } from './tray'
import { stopOcrService } from './paddleRecognize'
import { ApifoxPanel } from './apifoxView'
import { MulticaPanel } from './multicaView'
import { trackFloatWindow } from './floatWindows'

let win: BrowserWindow | null = null
let quitting = false
let multicaWebUrl: () => string | undefined = () => undefined
let multicaPanel: MulticaPanel | null = null
let commandWindow: BrowserWindow | null = null

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Workbench',
    icon: createAppIcon(256, 'bright'),
    backgroundColor: '#14161b',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  window.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) window.show()
  })
  window.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    window.hide()
  })
  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName === 'wb-terminal-window') {
      if (url !== 'about:blank') return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: 'Workbench · 终端与日志',
          width: 900,
          height: 540,
          minWidth: 360,
          minHeight: 280,
          backgroundColor: '#0c0e13',
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
        }
      }
    }
    if (frameName === COMMAND_WINDOW_NAME) {
      if (url !== 'about:blank' || commandWindow) return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...commandWindowBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea),
          frame: false,
          show: false,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          backgroundColor: '#14161b',
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
        }
      }
    }
    if (frameName?.startsWith('wb-float-')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: window,
          frame: false,
          transparent: true,
          show: false,
          skipTaskbar: true,
          resizable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          thickFrame: false,
          backgroundColor: '#00000000',
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
        }
      }
    }
    if (isExternalAuthUrl(url) && multicaPanel?.loadIfShown(url)) return { action: 'deny' }
    if (isEmbeddableMulticaUrl(url, multicaWebUrl())) {
      window.webContents.send(Events.multicaOpen, url)
      return { action: 'deny' }
    }
    if (isCompanyApifoxUrl(url)) {
      window.webContents.send(Events.apifoxOpen, url)
      return { action: 'deny' }
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('did-create-window', (child, details) => {
    if (details.frameName === 'wb-terminal-window') {
      child.webContents.on('will-navigate', (event) => event.preventDefault())
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    }
    if (details.frameName === COMMAND_WINDOW_NAME) {
      commandWindow = child
      child.webContents.on('will-navigate', (event) => event.preventDefault())
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      child.on('closed', () => {
        if (commandWindow === child) commandWindow = null
      })
    }
    if (details.frameName?.startsWith('wb-float-')) trackFloatWindow(details.frameName, child)
  })
  window.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    if (isCompanyApifoxUrl(url)) {
      window.webContents.send(Events.apifoxOpen, url)
      return
    }
    const panel = multicaPanelUrl(url, multicaWebUrl())
    if (panel) window.webContents.send(Events.multicaOpen, panel)
  })
  const followMulticaPage = (url: string, isMainFrame: boolean) => {
    if (isMainFrame || !isMulticaAppPage(url)) return
    const projectId = multicaProjectIdFromUrl(url)
    if (projectId) window.webContents.send(Events.multicaProject, projectId)
    window.webContents.send(Events.multicaIssue, { identifier: multicaIssueKeyFromUrl(url), url })
  }
  window.webContents.on('did-frame-navigate', (_event, url, _code, _text, isMainFrame) => followMulticaPage(url, isMainFrame))
  window.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => followMulticaPage(url, isMainFrame))
  if (!app.isPackaged) {
    window.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') window.webContents.toggleDevTools()
    })
  }

  if (process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

function showWindow(): void {
  if (!win || win.isDestroyed()) win = createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function toggleWindow(): void {
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) win.hide()
  else showWindow()
}

function notifyNewItems(items: TapdItem[], send: (channel: string, payload?: unknown) => void): void {
  if (!Notification.isSupported()) return
  const KIND: Record<TapdItem['kind'], string> = { story: '需求', bug: '缺陷', task: '任务' }
  const notification =
    items.length === 1
      ? new Notification({ title: `TAPD 新${KIND[items[0].kind]}`, body: `${items[0].workspaceName}：${items[0].title}` })
      : new Notification({
          title: `TAPD 新分配 ${items.length} 个单子`,
          body: items
            .slice(0, 3)
            .map((i) => `${KIND[i.kind]}：${i.title}`)
            .join('\n')
        })
  notification.on('click', () => {
    showWindow()
    send(Events.tapdFocus, items[0].key)
  })
  notification.show()
}

function notifyReport(kind: ReportKind, send: (channel: string, payload?: unknown) => void): void {
  if (!Notification.isSupported()) return
  const label = REPORT_KIND_LABELS[kind]
  const notification = new Notification({ title: `该写${label}了`, body: `点击打开工作台「汇报」生成${label}` })
  notification.on('click', () => {
    showWindow()
    send(Events.reportOpen, kind)
  })
  notification.show()
}

function bootstrap(): void {
  const services = createServices()
  const hotkey = new HotkeyManager()
  const send = (channel: string, payload?: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }
  hotkey.setHandler('window', toggleWindow)
  hotkey.setHandler('commandSearch', () => send(Events.commandSearchToggle))
  ipcMain.handle(Channels.commandWindowShow, (event) => wrap(() => {
    if (event.sender !== win?.webContents || !commandWindow || commandWindow.isDestroyed()) {
      throw new AppError('COMMAND_WINDOW_UNAVAILABLE', '无法打开搜索浮窗')
    }
    commandWindow.show()
    commandWindow.focus()
    return null
  }))
  ipcMain.handle(Channels.commandWindowRevealMain, (event) => wrap(() => {
    if (event.sender === win?.webContents) showWindow()
    return null
  }))
  hotkey.setHandler('vaultSearch', () => {
    showWindow()
    send(Events.vaultSearchOpen)
  })
  hotkey.setHandler('todo', () => {
    showWindow()
    send(Events.todoCompose)
  })
  hotkey.setHandler('assistant', () => {
    showWindow()
    send(Events.assistantOpen)
  })

  const tray = createTray({
    showWindow,
    quit: () => app.quit(),
    running: () =>
      services.runner
        .list()
        .filter((s) => s.status === 'running')
        .map((s) => ({ runId: s.runId, label: `${services.registry.nameOf(s.projectId)}:${s.script}` })),
    stop: (runId) => void services.runner.stop(runId)
  })
  services.runner.on('started', tray.refresh)
  services.runner.on('exit', tray.refresh)

  services.tapdToken.importFromMcp()
  const poller = new TapdPoller({
    service: services.tapd,
    seen: services.tapdSeen,
    hasToken: () => Boolean(services.tapdToken.get()),
    onBoard: (board) => send(Events.tapdUpdated, board),
    notify: (items) => notifyNewItems(items, send)
  })

  const report = new ReportController(services, (text) => send(Events.reportProgress, text))
  const knowledge = new KnowledgeController(services, (text) => send(Events.knowledgeProgress, text))
  const projects = new ProjectAdmin({
    mapPath: () => services.registry.mapPath(),
    vaultPath: () => services.prefs.get().vaultPath,
    reload: () => services.registry.load()
  })
  const clones = new RepoClone()
  multicaPanel = new MulticaPanel(
    () => win,
    () => services.prefs.get().multica?.webUrl,
    send
  )
  const apifoxPanel = new ApifoxPanel(() => win, send)
  registerIpc({ services, hotkey, poller, report, knowledge, projects, clones, multicaPanel, apifoxPanel, send })
  poller.start()
  const localDaemon = new LocalDaemonKeeper(
    () => resolveCliPath({ configured: services.prefs.get().multica?.cliPath, env: process.env }),
    app.getPath('userData')
  )
  localDaemon.start()
  const reminder = new ReportReminder({
    prefs: () => services.prefs.get().report?.reminders,
    exists: async (kind, range) => (await report.existing(kind, range)) !== null,
    notify: (kind) => notifyReport(kind, send)
  })
  reminder.start()
  const lookupSchedule = new LookupSchedule({
    prefs: () => services.prefs.get().lookup,
    projects: async () => (await services.registry.current()).projects,
    write: (project, today) =>
      writeProjectLookup({
        vaultPath: services.prefs.get().vaultPath,
        projectName: project.name,
        obsidianLink: project.obsidianLink,
        repoPath: project.repoPath,
        today
      }),
    markRan: (today) => services.prefs.update({ lookup: { lastRun: today } }),
    notify: (updated, failed) => {
      if (!Notification.isSupported()) return
      const failedText = failed ? `，${failed} 个失败` : ''
      new Notification({ title: '检索已更新', body: `${updated} 个项目${failedText}` }).show()
    }
  })
  lookupSchedule.start()

  services.registry.load().catch(() => undefined)
  services.registry.watch()
  void ensureWechatCli(services)

  Menu.setApplicationMenu(null)
  multicaWebUrl = () => services.prefs.get().multica?.webUrl
  win = createWindow()

  const saved = services.prefs.get()
  const hotkeyErrors: string[] = []
  for (const [id, accelerator, label] of [
    ['window', saved.hotkey, '唤起窗口'],
    ['commandSearch', saved.globalCommandHotkey ?? DEFAULT_GLOBAL_COMMAND_HOTKEY, '全局命令搜索'],
    ['vaultSearch', saved.vaultSearchHotkey ?? 'CommandOrControl+Shift+K', 'Vault 搜索'],
    ['todo', saved.todoHotkey ?? DEFAULT_TODO_HOTKEY, '新建待办'],
    ['assistant', saved.assistantHotkey ?? DEFAULT_ASSISTANT_HOTKEY, '唤起助手']
  ] as const) {
    try {
      hotkey.apply(id, accelerator)
    } catch (e) {
      hotkeyErrors.push(`${label}：${(e as Error).message}`)
    }
  }
  if (hotkeyErrors.length) {
    win.once('ready-to-show', () => {
      dialog.showMessageBox(win!, {
        type: 'warning',
        message: '全局快捷键注册失败',
        detail: `${hotkeyErrors.join('\n')}\n可以在「设置」中修改快捷键。`
      })
    })
  }

  app.on('second-instance', showWindow)

  app.on('before-quit', async (e) => {
    if (quitting) return
    e.preventDefault()
    if (services.runner.hasRunning()) {
      showWindow()
      const { response } = await dialog.showMessageBox(win!, {
        type: 'question',
        buttons: ['停止并退出', '取消'],
        defaultId: 0,
        cancelId: 1,
        message: '还有脚本正在运行',
        detail: '退出会停止所有正在运行的脚本。'
      })
      if (response !== 0) return
      await services.release.cancelAll()
      await services.runner.stopAll()
    }
    quitting = true
    app.quit()
  })

  app.on('will-quit', () => {
    localDaemon.stop()
    poller.stop()
    reminder.stop()
    lookupSchedule.stop()
    report.cancel()
    hotkey.dispose()
    services.registry.unwatch()
    tray.destroy()
    stopOcrService()
  })
}

// 开发调试时隔离偏好与单实例锁，避免影响日常使用的数据
if (process.env['WORKBENCH_USER_DATA']) app.setPath('userData', process.env['WORKBENCH_USER_DATA'])

// Windows 通知需要 AppUserModelId，否则不显示或显示为 Electron
app.setAppUserModelId('com.workbench.desktop')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // 关闭窗口只是隐藏到托盘，不退出应用
  app.on('window-all-closed', () => undefined)
  app.whenReady().then(bootstrap)
}
