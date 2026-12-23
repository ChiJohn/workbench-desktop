import { describe, expect, it } from 'vitest'
import { closesTapd, returnsOwnerToCreator } from './closing'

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

describe('returnsOwnerToCreator', () => {
  it('matches resolved and rejected transitions by code or label', () => {
    expect(returnsOwnerToCreator('resolved', '已解决')).toBe(true)
    expect(returnsOwnerToCreator('rejected', '已拒绝')).toBe(true)
    expect(returnsOwnerToCreator('status_9', '拒绝')).toBe(true)
    expect(returnsOwnerToCreator('rejected', '不予处理')).toBe(true)
    expect(returnsOwnerToCreator('in_progress', '接受/处理')).toBe(false)
    expect(returnsOwnerToCreator('done', '已完成')).toBe(false)
  })
})
