import { describe, expect, it } from 'vitest'
import { attentionRows } from './attention'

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