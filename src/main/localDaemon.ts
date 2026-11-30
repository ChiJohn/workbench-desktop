import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDaemonStatus, shouldStartLocalDaemon, type DaemonStatus } from '../core/multica/localDaemon'
import { multicaRuntimeEnv } from '../core/multica/multicaCli'
import { execCommand } from '../core/exec'

const POLL_MS = 20_000

/** 本机 Docker 的任务守护进程。桌面端退出不会停它；停了就由工作台再拉起。 */
export class LocalDaemonKeeper {
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(
    private readonly cliPath: () => string,
    private readonly userData: string,
    private readonly log: (message: string) => void = (message) => console.warn(message)
  ) {}

  start(): void {
    void this.tick()
    this.timer = setInterval(() => void this.tick(), POLL_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const bin = this.cliPath()
      const reports = await Promise.all([this.readStatus(bin), this.readStatus(bin, 'local')])
      if (!shouldStartLocalDaemon(reports)) return
      await this.startDaemon(bin, this.daemonId())
      this.log('本机 Multica 守护进程已拉起，不跟随桌面端退出')
    } catch (error) {
      this.log(`本机 Multica 守护进程没有拉起：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.ticking = false
    }
  }

  private async readStatus(bin: string, profile?: string): Promise<DaemonStatus | null> {
    try {
      const result = await execCommand(bin, [...(profile ? ['--profile', profile] : []), 'daemon', 'status', '--output', 'json'], {
        timeoutMs: 8_000,
        env: multicaRuntimeEnv(process.env)
      })
      return parseDaemonStatus(result.stdout)
    } catch {
      return null
    }
  }

  private daemonId(): string {
    const file = join(this.userData, 'multica-local-daemon.id')
    try {
      const existing = readFileSync(file, 'utf8').trim()
      if (existing) return existing
    } catch {
      // 第一次还没有这个文件
    }
    const id = randomUUID()
    writeFileSync(file, id, 'utf8')
    return id
  }

  private startDaemon(bin: string, daemonId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(bin, ['--profile', 'local', 'daemon', 'start', '--daemon-id', daemonId], {
        windowsHide: true,
        stdio: 'ignore',
        env: multicaRuntimeEnv(process.env)
      })
      const timer = setTimeout(() => {
        child.unref()
        resolve()
      }, 8_000)
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('exit', (code) => {
        clearTimeout(timer)
        if (code && code !== 0) reject(new Error(`multica daemon start 退出码 ${code}`))
        else resolve()
      })
    })
  }
}
