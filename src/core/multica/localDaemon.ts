export interface DaemonStatus {
  status?: string
  serverUrl?: string
}

/** 这个守护进程正在给本机 Docker 的 Multica（127.0.0.1:8080）跑任务。 */
export function daemonServesLocal(status: DaemonStatus): boolean {
  if (status.status !== 'running' || !status.serverUrl) return false
  try {
    const url = new URL(status.serverUrl)
    const host = url.hostname === '::1' ? 'localhost' : url.hostname
    return (host === 'localhost' || host === '127.0.0.1') && url.port === '8080'
  } catch {
    return false
  }
}

/**
 * 桌面端退出时只该停它自己的云端守护进程。
 * 没有任何守护进程在给本机 8080 跑任务时，工作台再拉起 profile local。
 * 查不到状态时不拉起，避免和还活着的进程各起一个。
 */
export function shouldStartLocalDaemon(reports: Array<DaemonStatus | null>): boolean {
  if (reports.length === 0 || reports.some((item) => item == null)) return false
  const known = reports.filter((item): item is DaemonStatus => item != null)
  if (known.some((item) => daemonServesLocal(item))) return false
  return known.every((item) => item.status === 'stopped' || (item.status === 'running' && !daemonServesLocal(item)))
}

export function parseDaemonStatus(stdout: string): DaemonStatus | null {
  try {
    const value = JSON.parse(stdout) as { status?: unknown; server_url?: unknown }
    if (!value || typeof value !== 'object') return null
    return {
      status: typeof value.status === 'string' ? value.status : undefined,
      serverUrl: typeof value.server_url === 'string' ? value.server_url : undefined
    }
  } catch {
    return null
  }
}
