import { shell, WebContentsView, type BrowserWindow } from 'electron'
import { Events } from '../shared/ipc'
import {
  isEmbeddableMulticaUrl,
  isExternalAuthUrl,
  isMulticaAppPage,
  multicaIssueKeyFromUrl,
  multicaProjectIdFromUrl
} from '../shared/multicaWeb'

export interface ViewBounds {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Multica 云端的登录凭证是 SameSite=Strict，嵌在工作台页面里的 iframe 带不走。
 * 这里用独立页面打开，Google 登录和回来后的页面都算 Multica 自己的顶级页面。
 */
export class MulticaPanel {
  private view: WebContentsView | null = null
  private shown = false
  /** 弹窗和浮层在页面里，独立页面会盖住它们，重叠时先藏起来。 */
  private covered = false

  constructor(
    private readonly window: () => BrowserWindow | null,
    private readonly baseUrl: () => string | undefined,
    private readonly send: (channel: string, payload?: unknown) => void
  ) {}

  show(url: string): void {
    if (!/^https?:\/\//i.test(url)) return
    const view = this.ensure()
    if (!this.shown) view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    this.attach()
    if (view.webContents.getURL() !== url) void view.webContents.loadURL(url).catch(() => undefined)
  }

  /** 面板正开着时，把 Google 登录留在这个页面里，不要丢到系统浏览器。 */
  loadIfShown(url: string): boolean {
    if (!this.shown || !this.view || this.view.webContents.isDestroyed()) return false
    void this.view.webContents.loadURL(url).catch(() => undefined)
    return true
  }

  bounds(rect: ViewBounds): void {
    if (!this.view || !this.shown) return
    this.view.setBounds({
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height))
    })
  }

  /** 全屏层打开时藏起页面，关掉后再露出来。页面本身不重新加载。 */
  cover(covered: boolean): void {
    if (covered === this.covered) return
    this.covered = covered
    const view = this.view
    if (!view || view.webContents.isDestroyed()) return
    view.setVisible(!covered && this.shown)
    if (covered) this.window()?.webContents.focus()
  }

  hide(): void {
    const win = this.window()
    if (this.view && win && !win.isDestroyed() && this.shown) win.contentView.removeChildView(this.view)
    this.shown = false
  }

  private attach(): void {
    const win = this.window()
    const view = this.view
    if (!win || win.isDestroyed() || !view || this.shown) return
    win.contentView.addChildView(view)
    this.shown = true
    view.setVisible(!this.covered)
  }

  private ensure(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    })
    // Let the workbench's themed host show through until the first page loads.
    view.setBackgroundColor('#00000000')
    view.webContents.once('did-finish-load', () => view.setBackgroundColor('#ffffff'))
    const chrome = process.versions.chrome
    view.webContents.setUserAgent(
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
    )
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (isExternalAuthUrl(url) || isEmbeddableMulticaUrl(url, this.baseUrl())) {
        void view.webContents.loadURL(url).catch(() => undefined)
        return { action: 'deny' }
      }
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    view.webContents.on('will-navigate', (event, url) => {
      if (!/^https?:\/\//i.test(url)) event.preventDefault()
    })
    view.webContents.on('did-navigate', (_event, url) => this.follow(url))
    view.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.follow(url)
    })
    this.view = view
    return view
  }

  private follow(url: string): void {
    if (!isMulticaAppPage(url)) return
    const projectId = multicaProjectIdFromUrl(url)
    if (projectId) this.send(Events.multicaProject, projectId)
    this.send(Events.multicaIssue, { identifier: multicaIssueKeyFromUrl(url), url })
  }
}
