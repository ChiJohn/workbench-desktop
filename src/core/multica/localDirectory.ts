import type { LocalDirectoryMode } from '../../shared/localDirectory'

export interface LocalDirectoryLink {
  projectId: string
  title: string
  repoPath: string
  /** 这个项目单独指定的模式。缺省用 plan 上的默认模式。 */
  mode?: LocalDirectoryMode
}

export interface LocalDirectoryResource {
  id: string
  resource_type?: string
  resource_ref?: {
    local_path?: string
    daemon_id?: string
    execution_mode?: string
  }
}

export interface LocalDirectoryChange {
  projectId: string
  title: string
  repoPath: string
  resourceId?: string
  mode: LocalDirectoryMode
}

export interface LocalDirectoryPlan {
  add: LocalDirectoryChange[]
  update: LocalDirectoryChange[]
  unchanged: number
}

export interface LocalRuntimeRef {
  status?: string
  daemon_id?: string | null
  runtime_mode?: string
}

/** 路径比较忽略斜杠方向、盘符大小写和末尾分隔符。 */
export function sameLocalPath(left: string, right: string): boolean {
  const normalize = (value: string) => value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  return normalize(left) === normalize(right)
}

/**
 * 每个项目在这台守护进程上只留一条本地目录。
 * 没有就新增；路径或执行模式不同就更新。别的电脑上的目录不动。
 * 资源上没写执行模式时，按 CLI 的默认 in_place 比较。
 */
export function planLocalDirectories(input: {
  links: LocalDirectoryLink[]
  resources: Record<string, LocalDirectoryResource[]>
  daemonId: string
  mode: LocalDirectoryMode
}): LocalDirectoryPlan {
  const add: LocalDirectoryChange[] = []
  const update: LocalDirectoryChange[] = []
  let unchanged = 0
  for (const link of input.links) {
    const current = (input.resources[link.projectId] ?? []).find(
      (resource) => resource.resource_type === 'local_directory' && resource.resource_ref?.daemon_id === input.daemonId
    )
    const mode = link.mode ?? input.mode
    if (!current) {
      add.push({ projectId: link.projectId, title: link.title, repoPath: link.repoPath, mode })
      continue
    }
    const ref = current.resource_ref
    const currentMode = ref?.execution_mode === 'worktree' ? 'worktree' : 'in_place'
    const path = ref?.local_path ?? ''
    if (currentMode === mode && sameLocalPath(path, link.repoPath)) unchanged += 1
    else update.push({ projectId: link.projectId, title: link.title, repoPath: link.repoPath, resourceId: current.id, mode })
  }
  return { add, update, unchanged }
}

/** 用已经连上当前服务的本机 runtime。停着的 profile 守护进程不算。 */
export function pickLocalDaemonId(runtimes: LocalRuntimeRef[], daemonStatus?: { status?: string; daemon_id?: string }): string | null {
  const online = runtimes.filter(
    (runtime) => runtime.status === 'online' && runtime.daemon_id && runtime.runtime_mode !== 'cloud'
  )
  const ids = [...new Set(online.map((runtime) => runtime.daemon_id as string))]
  if (daemonStatus?.status === 'running' && daemonStatus.daemon_id && ids.includes(daemonStatus.daemon_id)) {
    return daemonStatus.daemon_id
  }
  ids.sort((left, right) => {
    const count = (id: string) => online.filter((runtime) => runtime.daemon_id === id).length
    return count(right) - count(left) || left.localeCompare(right)
  })
  return ids[0] ?? null
}
