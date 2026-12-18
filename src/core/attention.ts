export interface AttentionRepo {
  id: string
  name: string
  branch: string | null
  changes: number
  behind: number
}

export interface AttentionTask {
  key: string
  title: string
  statusLabel: string
}

export interface AttentionIssue {
  identifier: string
  title: string
  status: string
}

export interface AttentionBuild {
  projectId: string
  name: string
  status: string
  title: string
}

export interface AttentionRow {
  id: string
  kind: 'multica' | 'cnb' | 'git' | 'tapd'
  label: string
  title: string
  projectId?: string
  taskKey?: string
  issue?: string
}

const REVIEW_STATUS = new Set(['in_review', 'done'])

/** 总览上需要人动手的项。进行中的智能体施工和成功的构建不放进来。 */
export function attentionRows(input: {
  repos: AttentionRepo[]
  tasks: AttentionTask[]
  issues: AttentionIssue[]
  builds: AttentionBuild[]
}): AttentionRow[] {
  const rows: (AttentionRow & { priority: number })[] = []
  for (const issue of input.issues) {
    if (!REVIEW_STATUS.has(issue.status)) continue
    rows.push({
      id: `multica:${issue.identifier}`,
      kind: 'multica',
      priority: issue.status === 'in_review' ? 1 : 2,
      label: issue.status === 'in_review' ? '待审查' : '待回填',
      title: `${issue.identifier} ${issue.title}`,
      issue: issue.identifier
    })
  }
  for (const build of input.builds) {
    if (build.status !== 'error' && build.status !== 'pending') continue
    rows.push({
      id: `cnb:${build.projectId}`,
      kind: 'cnb',
      priority: build.status === 'error' ? 0 : 6,
      label: build.status === 'error' ? '构建失败' : '构建中',
      title: `${build.name} ${build.title}`.trim(),
      projectId: build.projectId
    })
  }
  for (const repo of input.repos) {
    if (repo.changes <= 0 && repo.behind <= 0) continue
    const bits = [repo.branch ?? '游离头']
    if (repo.changes > 0) bits.push(`未提交 ${repo.changes}`)
    if (repo.behind > 0) bits.push(`落后 ${repo.behind}`)
    rows.push({
      id: `git:${repo.id}`,
      kind: 'git',
      priority: repo.behind > 0 ? 4 : 5,
      label: '仓库',
      title: `${repo.name} ${bits.join('，')}`,
      projectId: repo.id
    })
  }
  for (const task of input.tasks) {
    rows.push({
      id: `tapd:${task.key}`,
      kind: 'tapd',
      priority: 3,
      label: task.statusLabel || '待处理',
      title: task.title,
      taskKey: task.key
    })
  }
  return rows.sort((a, b) => a.priority - b.priority).map(({ priority: _priority, ...row }) => row)
}
