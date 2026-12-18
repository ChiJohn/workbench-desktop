import { BrowserWindow, ipcMain } from 'electron'
import { Channels } from '../shared/ipc'
import type { ViewBounds } from './multicaView'
import { wrap } from '../core/result'

const floats = new Map<string, BrowserWindow>()
const pending = new Map<string, ViewBounds>()

export function trackFloatWindow(name: string, child: BrowserWindow): void {
  floats.set(name, child)
  child.on('closed', () => {
    if (floats.get(name) === child) floats.delete(name)
    pending.delete(name)
  })
  const rect = pending.get(name)
  const parent = child.getParentWindow()
  if (rect && parent) placeFloat(parent, name, rect)
}

export function placeFloat(parent: BrowserWindow, name: string, rect: ViewBounds): void {
  const child = floats.get(name)
  if (!child || child.isDestroyed() || parent.isDestroyed()) {
    pending.set(name, rect)
    return
  }
  pending.delete(name)
  const content = parent.getContentBounds()
  child.setBounds({
    x: Math.round(content.x + rect.x),
    y: Math.round(content.y + rect.y),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height))
  })
  if (!child.isVisible()) child.showInactive()
}

export function registerFloatWindows(): void {
  ipcMain.handle(Channels.floatPlace, (event, name: string, rect: ViewBounds) =>
    wrap(() => {
      const parent = BrowserWindow.fromWebContents(event.sender)
      if (parent && name.startsWith('wb-float-')) placeFloat(parent, name, rect)
      return null
    })
  )
}
