import { describe, expect, it } from 'vitest'
import { pickLocalDaemonId, planLocalDirectories } from './localDirectory'

const link = { projectId: 'p1', title: '后台', repoPath: 'D:\\job\\code\\lvcc-manage-admin' }

describe('planLocalDirectories', () => {
  it('adds an in-place directory when the project has none', () => {
    const plan = planLocalDirectories({ links: [link], resources: { p1: [] }, daemonId: 'd1', mode: 'in_place' })
    expect(plan.add).toEqual([{ projectId: 'p1', title: '后台', repoPath: link.repoPath, mode: 'in_place' }])
    expect(plan.update).toEqual([])
    expect(plan.unchanged).toBe(0)
  })

  it('leaves a directory that already uses the selected mode and path', () => {
    const plan = planLocalDirectories({
      links: [link],
      resources: {
        p1: [
          {
            id: 'res1',
            resource_type: 'local_directory',
            resource_ref: { local_path: 'D:/job/code/lvcc-manage-admin', daemon_id: 'd1', execution_mode: 'worktree' }
          }
        ]
      },
      daemonId: 'd1',
      mode: 'worktree'
    })
    expect(plan.add).toEqual([])
    expect(plan.update).toEqual([])
    expect(plan.unchanged).toBe(1)
  })

  it('treats a directory without an execution mode as in_place', () => {
    const plan = planLocalDirectories({
      links: [link],
      resources: {
        p1: [{ id: 'res1', resource_type: 'local_directory', resource_ref: { local_path: link.repoPath, daemon_id: 'd1' } }]
      },
      daemonId: 'd1',
      mode: 'in_place'
    })
    expect(plan.unchanged).toBe(1)
    expect(plan.update).toEqual([])
  })

  it('updates the mode when the folder is already attached', () => {
    const plan = planLocalDirectories({
      links: [link],
      resources: {
        p1: [
          {
            id: 'res1',
            resource_type: 'local_directory',
            resource_ref: { local_path: link.repoPath, daemon_id: 'd1', execution_mode: 'in_place' }
          }
        ]
      },
      daemonId: 'd1',
      mode: 'worktree'
    })
    expect(plan.update).toEqual([{ projectId: 'p1', title: '后台', repoPath: link.repoPath, resourceId: 'res1', mode: 'worktree' }])
    expect(plan.add).toEqual([])
  })

  it('does not treat another computer’s folder as this daemon’s directory', () => {
    const plan = planLocalDirectories({
      links: [link],
      resources: {
        p1: [
          {
            id: 'res-other',
            resource_type: 'local_directory',
            resource_ref: { local_path: 'C:\\other', daemon_id: 'other', execution_mode: 'in_place' }
          }
        ]
      },
      daemonId: 'd1',
      mode: 'in_place'
    })
    expect(plan.add).toEqual([{ projectId: 'p1', title: '后台', repoPath: link.repoPath, mode: 'in_place' }])
  })

  it('uses a project mode when set and the default for the rest', () => {
    const plan = planLocalDirectories({
      links: [link, { projectId: 'p2', title: '小程序', repoPath: 'D:\\job\\code\\lvcc', mode: 'worktree' }],
      resources: { p1: [], p2: [] },
      daemonId: 'd1',
      mode: 'in_place'
    })
    expect(plan.add.map((item) => [item.projectId, item.mode])).toEqual([
      ['p1', 'in_place'],
      ['p2', 'worktree']
    ])
  })
})

describe('pickLocalDaemonId', () => {
  it('uses the online local runtime and ignores a stopped daemon status', () => {
    expect(
      pickLocalDaemonId(
        [
          { status: 'online', daemon_id: 'd1', runtime_mode: 'local' },
          { status: 'offline', daemon_id: 'd2', runtime_mode: 'local' }
        ],
        { status: 'stopped' }
      )
    ).toBe('d1')
  })

  it('returns null when no local runtime is online', () => {
    expect(pickLocalDaemonId([{ status: 'online', daemon_id: 'cloud', runtime_mode: 'cloud' }])).toBeNull()
  })
})
