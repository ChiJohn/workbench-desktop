import { describe, expect, it } from 'vitest'
import { lookupDue } from './schedule'

const at = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  return new Date(y, m - 1, d, h, min)
}

describe('lookupDue', () => {
  it('is due on a workday after 09:00', () => {
    expect(lookupDue(at('2026-12-11', '08:59'), undefined)).toBe(false)
    expect(lookupDue(at('2026-12-11', '09:00'), undefined)).toBe(true)
  })

  it('skips weekends, a finished day, and the off switch', () => {
    expect(lookupDue(at('2026-12-12', '10:00'), undefined)).toBe(false)
    expect(lookupDue(at('2026-12-11', '18:00'), { lastRun: '2026-12-11' })).toBe(false)
    expect(lookupDue(at('2026-12-11', '18:00'), { enabled: false })).toBe(false)
  })

  it('follows a custom time', () => {
    expect(lookupDue(at('2026-12-11', '07:30'), { time: '07:30' })).toBe(true)
    expect(lookupDue(at('2026-12-11', '07:29'), { time: '07:30' })).toBe(false)
  })
})
