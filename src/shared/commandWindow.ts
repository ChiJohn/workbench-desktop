export const COMMAND_WINDOW_NAME = 'wb-command-search'
export const DEFAULT_GLOBAL_COMMAND_HOTKEY = 'CommandOrControl+Alt+Space'

interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export function commandWindowBounds(area: Bounds): Bounds {
  const width = Math.min(620, Math.max(1, area.width - 24))
  const height = Math.min(520, Math.max(1, area.height - 24))
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.min(Math.round(area.height * 0.1), Math.round((area.height - height) / 2)),
    width,
    height
  }
}

export type CommandDestination = 'external' | 'project-shortcut'

export function needsMainWindow(destination?: CommandDestination, modifier = false): boolean {
  return destination !== 'external' && !(destination === 'project-shortcut' && modifier)
}
