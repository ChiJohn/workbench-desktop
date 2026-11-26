import { describe, expect, it } from 'vitest'
import { closesTapd } from './closing'

describe('closesTapd', () => {
  it('closes a task only when its status is done', () => {
    expect(closesTapd('task', 'done', '已完成', false)).toBe(true)
    expect(closesTapd('task', 'progressing', '进行中', false)).toBe(false)
  })

  it('closes stories and bugs on a finished label or a workflow end state', () => {
    expect(closesTapd('bug', 'resolved', '已解决', false)).toBe(true)
    expect(closesTapd('bug', 'closed', '已关闭', true)).toBe(true)
    expect(closesTapd('story', 'status_8', '已上线', true)).toBe(true)
    expect(closesTapd('story', 'status_6', '研发中', false)).toBe(false)
    expect(closesTapd('story', 'open', '未完成', false)).toBe(false)
  })
})
