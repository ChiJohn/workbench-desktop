import { describe, expect, it } from 'vitest'
import type { ShellSession } from '../../shared/types'
import { TerminalLaunchSessions } from './terminalLaunch'

const session: ShellSession = {
  id: 'shell-a', title: 'A', cwd: 'D:/task-a', pid: 1, kind: 'powershell', status: 'running', exitCode: null
}
const result = { session }

describe('terminal task sessions', () => {
  it('prevents a concurrent launch for the same task and reuses the running session', async () => {
    const sessions = new TerminalLaunchSessions()
    let finish!: (value: typeof result) => void
    const active = sessions.run('A', () => new Promise<typeof result>((resolve) => { finish = resolve }))
    await expect(sessions.run('A', async () => result)).rejects.toThrow('正在启动')
    finish(result)
    await active
    expect(sessions.find('A', [session])).toEqual(session)
    expect(sessions.find('B', [session])).toBeNull()
    expect(sessions.find('A', [{ ...session, status: 'exited' }])).toBeNull()
  })

  it('releases the task after a failed launch so a retry can open its terminal', async () => {
    const sessions = new TerminalLaunchSessions()
    await expect(sessions.run('A', async () => { throw new Error('spawn failed') })).rejects.toThrow('spawn failed')
    expect(sessions.find('A', [session])).toBeNull()
    await expect(sessions.run('A', async () => result)).resolves.toEqual(result)
  })
})
