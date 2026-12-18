import type { ShellSession } from '../../shared/types'
import { AppError } from '../result'

/** Tracks terminals for this app run; durable directory bindings are stored separately. */
export class TerminalLaunchSessions {
  private readonly pending = new Set<string>()
  private readonly byTask = new Map<string, string>()

  find(key: string | undefined, sessions: ShellSession[]): ShellSession | null {
    if (!key) return null
    const id = this.byTask.get(key)
    if (!id) return null
    const running = sessions.find((session) => session.id === id && session.status === 'running')
    if (!running) this.byTask.delete(key)
    return running ?? null
  }

  async run<T extends { session: ShellSession }>(key: string | undefined, launch: () => Promise<T>): Promise<T> {
    if (!key) return launch()
    if (this.pending.has(key)) throw new AppError('TERMINAL_START_PENDING', '此任务正在启动，请稍等')
    this.pending.add(key)
    try {
      const result = await launch()
      this.byTask.set(key, result.session.id)
      return result
    } finally {
      this.pending.delete(key)
    }
  }
}
