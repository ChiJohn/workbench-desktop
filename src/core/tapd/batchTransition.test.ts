import { describe, expect, it } from 'vitest'
import { batchTransitionChoices } from './batchTransition'

describe('batchTransitionChoices', () => {
  it('groups by label, skips blocked steps, and keeps the first target for a repeated label', () => {
    const choices = batchTransitionChoices([
      {
        key: 'story:1',
        transitions: [
          { to: 'doing', label: '研发中', blockedBy: [] },
          { to: 'done', label: '已上线', blockedBy: ['版本'] },
          { to: 'doing-2', label: '研发中', blockedBy: [] }
        ]
      },
      {
        key: 'story:2',
        transitions: [{ to: 'dev', label: '研发中', blockedBy: [] }]
      },
      {
        key: 'bug:1',
        transitions: [{ to: 'resolved', label: '已解决', blockedBy: [] }]
      }
    ])
    expect(choices).toEqual([
      {
        label: '研发中',
        targets: [
          { key: 'story:1', to: 'doing' },
          { key: 'story:2', to: 'dev' }
        ]
      },
      { label: '已解决', targets: [{ key: 'bug:1', to: 'resolved' }] }
    ])
  })
})