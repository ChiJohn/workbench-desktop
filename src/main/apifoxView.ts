import { WebContentsView, type BrowserWindow } from 'electron'
import { Events } from '../shared/ipc'
import { isCompanyApifoxUrl } from '../shared/apifoxWeb'
import type { ViewBounds } from './multicaView'

/** 公司 Apifox。登录留在这个页面里，接口地址回传给工作台。 */
export class ApifoxPanel {
  private view: WebContentsView | null = null
  private shown = false
  private covered = false

  constructor(
    private readonly window: () => BrowserWindow | null,
    private readonly send: (channel: string, payload?: unknown) => void
  ) {}

  show(url: string): void {
    if (!isCompanyApifoxUrl(url)) return
    const view = this.ensure()
    if (!this.shown) view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    this.attach()
    if (view.webContents.getURL() !== url) void view.webContents.loadURL(url).catch(() => undefined)
    else this.follow(view.webContents.getURL(), view.webContents.getTitle())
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
        partition: 'persist:apifox',
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    })
    view.setBackgroundColor('#ffffff')
    const chrome = process.versions.chrome
    view.webContents.setUserAgent(
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
    )
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        void view.webContents.loadURL(url).catch(() => undefined)
        return { action: 'deny' }
      }
      return { action: 'deny' }
    })
    view.webContents.on('will-navigate', (event, url) => {
      if (!/^https?:\/\//i.test(url)) event.preventDefault()
    })
    const report = () => this.follow(view.webContents.getURL(), view.webContents.getTitle())
    view.webContents.on('did-navigate', report)
    view.webContents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (isMainFrame) report()
    })
    view.webContents.on('page-title-updated', report)
    this.view = view
    return view
  }

  private follow(url: string, title: string): void {
    if (!isCompanyApifoxUrl(url)) return
    this.send(Events.apifoxPage, { url, title })
  }
}
