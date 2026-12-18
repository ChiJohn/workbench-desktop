import { describe, expect, it } from 'vitest'
import { commandWindowBounds, needsMainWindow } from '../../shared/commandWindow'

describe('standalone command search', () => {
  it('positions inside the cursor display, including displays with negative coordinates', () => {
    expect(commandWindowBounds({ x: -1280, y: 40, width: 1280, height: 900 })).toEqual({
      x: -950, y: 130, width: 620, height: 520
    })
  })

  it('shrinks to fit the usable area of a small display', () => {
    expect(commandWindowBounds({ x: 0, y: 40, width: 400, height: 300 })).toEqual({
      x: 12, y: 52, width: 376, height: 276
    })
  })

  it('reveals the workbench only for actions that use its UI', () => {
    expect(needsMainWindow()).toBe(true)
    expect(needsMainWindow('external')).toBe(false)
    expect(needsMainWindow('project-shortcut')).toBe(true)
    expect(needsMainWindow('project-shortcut', true)).toBe(false)
  })
})
