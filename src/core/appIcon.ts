/** BGRA。托盘用蓝底浅格。任务栏用深色底、白格，缩到小图标时四格才分得开。 */
const TONES = {
  standard: {
    accent: [255, 168, 94, 255] as [number, number, number, number],
    mark: [250, 245, 242, 255] as [number, number, number, number]
  },
  bright: {
    accent: [60, 42, 30, 255] as [number, number, number, number],
    mark: [255, 255, 255, 255] as [number, number, number, number]
  }
}

export type AppIconTone = keyof typeof TONES

function insideRounded(x: number, y: number, size: number, radius: number): boolean {
  const cx = Math.max(radius, Math.min(size - radius, x))
  const cy = Math.max(radius, Math.min(size - radius, y))
  return Math.hypot(x - cx, y - cy) <= radius
}

function inPane(x: number, y: number, size: number): boolean {
  const margin = size * 0.2
  const gap = size * 0.08
  const pane = (size - margin * 2 - gap) / 2
  const origins = [margin, margin + pane + gap]
  const inSpan = (value: number) => origins.some((origin) => value >= origin && value < origin + pane)
  return inSpan(x) && inSpan(y)
}

/** 把运行时画的 BGRA 图标写成 Windows ICO，给安装包用。 */
export function iconIco(bitmap: Buffer): Buffer {
  const size = Math.sqrt(bitmap.length / 4)
  if (!Number.isInteger(size) || size < 1 || size > 256) throw new Error('图标边长需要是 1 到 256 的整数')
  const xorSize = size * size * 4
  const maskStride = Math.ceil(size / 32) * 4
  const maskSize = maskStride * size
  const dib = 40
  const imageSize = dib + xorSize + maskSize
  const buf = Buffer.alloc(6 + 16 + imageSize)
  buf.writeUInt16LE(0, 0)
  buf.writeUInt16LE(1, 2)
  buf.writeUInt16LE(1, 4)
  buf.writeUInt8(size === 256 ? 0 : size, 6)
  buf.writeUInt8(size === 256 ? 0 : size, 7)
  buf.writeUInt16LE(1, 10)
  buf.writeUInt16LE(32, 12)
  buf.writeUInt32LE(imageSize, 14)
  buf.writeUInt32LE(22, 18)
  buf.writeUInt32LE(40, 22)
  buf.writeInt32LE(size, 26)
  buf.writeInt32LE(size * 2, 30)
  buf.writeUInt16LE(1, 34)
  buf.writeUInt16LE(32, 36)
  buf.writeUInt32LE(xorSize + maskSize, 42)
  for (let y = 0; y < size; y++) {
    bitmap.copy(buf, 62 + y * size * 4, (size - 1 - y) * size * 4, (size - y) * size * 4)
  }
  const maskAt = 62 + xorSize
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y
    for (let x = 0; x < size; x++) {
      if (bitmap[(srcY * size + x) * 4 + 3] !== 0) continue
      const at = maskAt + y * maskStride + (x >> 3)
      buf[at] |= 0x80 >> (x & 7)
    }
  }
  return buf
}

/** 圆角方块上的四格工作台。托盘用 standard，任务栏用 bright。 */
export function renderAppIcon(size: number, tone: AppIconTone = 'standard'): Buffer {
  const colors = TONES[tone]
  const buf = Buffer.alloc(size * size * 4)
  const radius = size * 0.22
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5
      const py = y + 0.5
      if (!insideRounded(px, py, size, radius)) continue
      buf.set(inPane(px, py, size) ? colors.mark : colors.accent, (y * size + x) * 4)
    }
  }
  return buf
}
