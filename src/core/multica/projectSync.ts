import { hasRepoPath, matchProjects, vaultFolderName, type RawProject, type RepoRef } from './projectMatch'

export const REPO_PATH_LABEL = '代码仓库目录：'

export interface ProjectSyncChange {
  repoId: string
  title: string
  projectId?: string
  description: string
}

export interface ProjectSyncFolder {
  repoId: string
  title: string
  repoPath: string
  /** 已有项目才有。新建的要等 create 返回 id。 */
  projectId?: string
}

export interface ProjectSyncPlan {
  create: ProjectSyncChange[]
  update: ProjectSyncChange[]
  /** 本机有目录、可以挂本地目录的仓库。新建的还没有 projectId。 */
  folders: ProjectSyncFolder[]
  unchanged: number
  unavailable: number
}

const MATCH_RANK = { manual: 0, path: 1, name: 2 }

/** 描述里已经有仓库路径时不改。有旧的「代码仓库目录」行就替换，否则追加。 */
export function descriptionWithRepoPath(description: string | null | undefined, repoPath: string): string | null {
  const text = (description ?? '').replace(/\r\n/g, '\n')
  if (hasRepoPath(text, repoPath)) return null
  const line = `${REPO_PATH_LABEL}${repoPath}`
  const lines = text.split('\n')
  const index = lines.findIndex((item) => item.trim().startsWith(REPO_PATH_LABEL))
  if (index >= 0) {
    lines[index] = line
    return lines.join('\n')
  }
  const trimmed = text.replace(/\s+$/, '')
  return trimmed ? `${trimmed}\n\n${line}` : line
}

const LINK_RANK = { manual: 0, path: 1, name: 2 }

/** 一个仓库对上多个 Multica 项目时，保留手工、路径、同名，同档取 id 较小的。 */
export function pickLinkedMulticaProject<T extends { id: string; repoId: string | null; matchedBy: 'manual' | 'path' | 'name' | null }>(
  projects: T[],
  repoId: string
): T | null {
  const linked = projects.filter((project) => project.repoId === repoId)
  linked.sort((a, b) => {
    const left = LINK_RANK[a.matchedBy ?? 'name']
    const right = LINK_RANK[b.matchedBy ?? 'name']
    return left - right || a.id.localeCompare(b.id)
  })
  return linked[0] ?? null
}

function syncTitle(repo: RepoRef): string {
  return vaultFolderName(repo.obsidianLink) || repo.name?.trim() || repo.repoPath
}

/**
 * 工作台仓库 → multica 项目。
 * 没有对应项目就新建；对应上了但描述里没有仓库路径就补上。
 * 同一个 multica 项目只归给一个仓库。
 */
export function planProjectSync(projects: RawProject[], repos: RepoRef[], manual: Record<string, string>): ProjectSyncPlan {
  const matches = matchProjects(projects, repos, manual)
  const used = new Set<string>()
  const create: ProjectSyncChange[] = []
  const update: ProjectSyncChange[] = []
  const folders: ProjectSyncFolder[] = []
  let unchanged = 0
  let unavailable = 0
  const ordered = [...repos].sort((a, b) => a.id.localeCompare(b.id))
  for (const repo of ordered) {
    if (repo.available === false || !repo.repoPath.trim()) {
      unavailable += 1
      continue
    }
    const linked = projects
      .filter((project) => matches.get(project.id)?.repoId === repo.id && !used.has(project.id))
      .sort((a, b) => {
        const left = MATCH_RANK[matches.get(a.id)?.matchedBy ?? 'name']
        const right = MATCH_RANK[matches.get(b.id)?.matchedBy ?? 'name']
        return left - right || a.id.localeCompare(b.id)
      })
    const current = linked[0]
    if (!current) {
      const title = syncTitle(repo)
      create.push({ repoId: repo.id, title, description: `${REPO_PATH_LABEL}${repo.repoPath}` })
      folders.push({ repoId: repo.id, title, repoPath: repo.repoPath })
      continue
    }
    used.add(current.id)
    folders.push({ repoId: repo.id, title: current.title, repoPath: repo.repoPath, projectId: current.id })
    const description = descriptionWithRepoPath(current.description, repo.repoPath)
    if (description === null) unchanged += 1
    else update.push({ repoId: repo.id, title: current.title, projectId: current.id, description })
  }
  return { create, update, folders, unchanged, unavailable }
}
