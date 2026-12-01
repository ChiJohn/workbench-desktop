import { describe, expect, it } from 'vitest'
import { iconIco, renderAppIcon } from './appIcon'

const pixel = (buf: Buffer, size: number, x: number, y: number) => {
  const i = (y * size + x) * 4
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}

describe('app icon', () => {
  it('draws a blue tile with four light panes and transparent corners', () => {
    const size = 32
    const buf = renderAppIcon(size)
    expect(buf).toHaveLength(size * size * 4)
    expect(pixel(buf, size, 0, 0)).toEqual([0, 0, 0, 0])
    expect(pixel(buf, size, 8, 8)).toEqual([250, 245, 242, 255])
    expect(pixel(buf, size, 16, 16)).toEqual([255, 168, 94, 255])
    expect(pixel(buf, size, 23, 8)).toEqual([250, 245, 242, 255])
  })

  it('draws a dark tile with white panes for the taskbar', () => {
    const size = 32
    const buf = renderAppIcon(size, 'bright')
    expect(pixel(buf, size, 8, 8)).toEqual([255, 255, 255, 255])
    expect(pixel(buf, size, 16, 16)).toEqual([60, 42, 30, 255])
    expect(pixel(buf, size, 23, 8)).toEqual([255, 255, 255, 255])
  })

  it('writes a 32-bit ico with transparent corners masked out', () => {
    const size = 16
    const ico = iconIco(renderAppIcon(size, 'bright'))
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(1)
    expect(ico.readUInt8(6)).toBe(size)
    expect(ico.readUInt16LE(12)).toBe(32)
    expect(ico.readInt32LE(30)).toBe(size * 2)
    expect(ico.subarray(62, 62 + size * size * 4).includes(255)).toBe(true)
    expect(ico[62 + size * size * 4]).not.toBe(0)
  })
})
