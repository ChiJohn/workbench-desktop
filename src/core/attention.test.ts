import { describe, expect, it } from 'vitest'
import {
  attentionRows,
  ignoreAttentionId,
  partitionAttentionRows,
  readIgnoredAttention,
  restoreAttentionId
} from './attention'

describe('attentionRows', () => {
  it('keeps review, failed builds, dirty repos and open tasks', () => {
    const rows = attentionRows({
      repos: [
        { id: 'clean', name: '干净', branch: 'main', changes: 0, behind: 0 },
        { id: 'dirty', name: '旅游后台', branch: 'feat/pay', changes: 2, behind: 0 },
        { id: 'behind', name: '落后', branch: 'main', changes: 0, behind: 1 }
      ],
      tasks: [{ key: 'story:1', title: '改价格', statusLabel: '实现中' }],
      issues: [
        { identifier: 'JINB-1', title: '待看', status: 'in_review' },
        { identifier: 'JINB-2', title: '正在做', status: 'in_progress' },
        { identifier: 'JINB-3', title: '要回填', status: 'done' }
      ],
      builds: [
        { projectId: 'ok', name: '甲', status: 'success', title: '好了' },
        { projectId: 'pending', name: '丙', status: 'pending', title: '构建中' },
        { projectId: 'bad', name: '乙', status: 'error', title: '失败了' }
      ]
    })
    expect(rows.map((row) => row.id)).toEqual([
      'cnb:bad', 'multica:JINB-1', 'multica:JINB-3', 'tapd:story:1', 'git:behind', 'git:dirty', 'cnb:pending'
    ])
    expect(rows[1]?.label).toBe('待审查')
    expect(rows[2]?.label).toBe('待回填')
    expect(rows.find((row) => row.id === 'git:dirty')?.title).toContain('未提交 2')
  })
})

describe('ignored attention helpers', () => {
  it('parses and deduplicates persisted ids safely', () => {
    expect(readIgnoredAttention(null)).toEqual([])
    expect(readIgnoredAttention('{bad json')).toEqual([])
    expect(readIgnoredAttention('{"a":1}')).toEqual([])
    expect(readIgnoredAttention('["git:a", "", 123, "git:a", "tapd:1"]')).toEqual(['git:a', 'tapd:1'])
  })

  it('ignores, restores and partitions attention rows without stale ghosts', () => {
    const rows = attentionRows({
      repos: [{ id: 'dirty', name: '旅游后台', branch: 'feat/pay', changes: 2, behind: 0 }],
      tasks: [{ key: 'story:1', title: '改价格', statusLabel: '实现中' }],
      issues: [],
      builds: []
    })
    const ids = ignoreAttentionId(ignoreAttentionId([], 'git:dirty'), 'tapd:closed-ghost')
    expect(ignoreAttentionId(ids, 'git:dirty')).toBe(ids)

    const { active, ignored } = partitionAttentionRows(rows, ids)
    expect(active.map((r) => r.id)).toEqual(['tapd:story:1'])
    expect(ignored.map((r) => r.id)).toEqual(['git:dirty'])

    const restored = restoreAttentionId(ids, 'git:dirty')
    expect(restored).toEqual(['tapd:closed-ghost'])
    expect(partitionAttentionRows(rows, restored).active.map((r) => r.id)).toEqual(['tapd:story:1', 'git:dirty'])
  })
})