import { WebContentsView, type BrowserWindow } from 'electron'
import { Events } from '../shared/ipc'
import { apifoxApiFromDocument, isCompanyApifoxUrl, type ApifoxDocumentSnapshot } from '../shared/apifoxWeb'
import type { ViewBounds } from './multicaView'

/**
 * 文档页的标题行：方法徽章、接口名、下面一行拼好的地址。
 * 调试页则是方法输入框和路径框。地址栏都不带接口 id。
 */
const READ_OPEN_API = `(() => {
  const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim()
  const title = document.querySelector('h1.text-2xl.font-bold')
  if (title) {
    const badge = title.previousElementSibling
    const method = badge && badge.classList.contains('font-mono') ? clean(badge.textContent) : ''
    const block = title.closest('.space-y-4')
    const urlNode = block && block.querySelector('.break-all > span')
    const endpoint = clean(urlNode && urlNode.textContent)
    if (method && endpoint) return { name: clean(title.textContent), method, endpoint, pageUrl: location.href }
  }
  const methodInput = document.querySelector('input#method')
  const pathField = document.querySelector('[placeholder="/path"]')
  if (!methodInput || !pathField) return null
  const endpoint = clean(pathField.value || pathField.textContent)
  if (!methodInput.value || !endpoint) return null
  return { name: '', method: methodInput.value, endpoint, pageUrl: location.href }
})()`

/** 公司 Apifox。登录留在这个页面里，当前接口从页面上读。 */
export class ApifoxPanel {
  private view: WebContentsView | null = null
  private shown = false
  private covered = false
  private seen = ''
  private timer: ReturnType<typeof setInterval> | null = null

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
    else if (this.shown) void this.readOpenApi(view)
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
    // Let the workbench's themed host show through until the first page loads.
    view.setBackgroundColor('#00000000')
    view.webContents.once('did-finish-load', () => view.setBackgroundColor('#ffffff'))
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
    view.webContents.on('did-navigate', () => {
      this.seen = ''
      this.send(Events.apifoxApi, null)
      report()
    })
    view.webContents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (isMainFrame) report()
    })
    view.webContents.on('page-title-updated', report)
    view.webContents.on('did-finish-load', () => void this.readOpenApi(view))
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => void this.readOpenApi(view), 700)
    this.view = view
    return view
  }

  private async readOpenApi(view: WebContentsView): Promise<void> {
    if (!this.shown || this.covered || view.webContents.isDestroyed()) return
    const snapshot = await view.webContents.executeJavaScript(READ_OPEN_API, true).catch(() => null)
    const api = isDocumentSnapshot(snapshot) ? apifoxApiFromDocument(snapshot) : null
    const key = api ? `${api.method} ${api.path} ${api.name} ${api.url}` : ''
    if (key === this.seen) return
    this.seen = key
    this.send(Events.apifoxApi, api)
  }

  private follow(url: string, title: string): void {
    if (!isCompanyApifoxUrl(url)) return
    this.send(Events.apifoxPage, { url, title })
  }
}

function isDocumentSnapshot(value: unknown): value is ApifoxDocumentSnapshot {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return typeof record.name === 'string' && typeof record.method === 'string' && typeof record.endpoint === 'string' && typeof record.pageUrl === 'string'
}
