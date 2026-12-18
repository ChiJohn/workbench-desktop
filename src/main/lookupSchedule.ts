import { AppError } from '../core/result'
import { lookupDue } from '../core/lookup/schedule'
import { formatDate } from '../shared/reportPeriod'
import type { LookupPrefs, Project } from '../shared/types'

const CHECK_INTERVAL_MS = 60_000
const FIRST_CHECK_MS = 15_000

export interface LookupScheduleDeps {
  prefs(): LookupPrefs | undefined
  projects(): Promise<Project[]>
  write(project: Project, today: string): Promise<unknown>
  markRan(today: string): void
  notify(updated: number, failed: number): void
}

/** 每分钟看一次。工作日到点后扫描可用项目，当天只跑一轮 */
export class LookupSchedule {
  private timers: NodeJS.Timeout[] = []
  private checking = false

  constructor(private readonly deps: LookupScheduleDeps) {}

  start(): void {
    this.stop()
    this.timers.push(setTimeout(() => void this.check(), FIRST_CHECK_MS), setInterval(() => void this.check(), CHECK_INTERVAL_MS))
  }

  stop(): void {
    this.timers.forEach(clearTimeout)
    this.timers = []
  }

  async check(now = new Date()): Promise<void> {
    if (this.checking || !lookupDue(now, this.deps.prefs())) return
    this.checking = true
    const today = formatDate(now)
    try {
      const projects = (await this.deps.projects()).filter((project) => project.available)
      let updated = 0
      let failed = 0
      for (const project of projects) {
        try {
          await this.deps.write(project, today)
          updated += 1
        } catch (error) {
          if (error instanceof AppError && error.code === 'LOOKUP_EMPTY') continue
          if (error instanceof AppError && error.code === 'VAULT_MISSING') return
          failed += 1
        }
      }
      this.deps.markRan(today)
      if (updated || failed) this.deps.notify(updated, failed)
    } finally {
      this.checking = false
    }
  }
}
