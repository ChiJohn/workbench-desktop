import { useEffect } from 'react'
import type { RecentWork } from '../../shared/recentWork'
import type { Project, TapdItem } from '../../shared/types'
import { useRecentWork } from './stores/recentWork'
import { useUi } from './stores/ui'

export const RECENT_GROUP_LABELS: Record<RecentWork['kind'], string> = {
  project: '项目',
  tapd: 'TAPD',
  multica: 'Multica',
  apifox: '接口'
}

export function recentWorkLabel(item: RecentWork): string {
  return item.title || (item.kind === 'apifox' ? `接口 ${item.id}` : item.id)
}

export function openRecentWork(item: RecentWork): void {
  const ui = useUi.getState()
  useRecentWork.getState().record(item)
  switch (item.kind) {
    case 'project':
      ui.showOverview()
      ui.focusProject(item.id)
      break
    case 'tapd':
      ui.openWorkspace('tasks')
      ui.setTaskKey(item.id)
      break
    case 'multica':
      ui.openIssue(item.id, item.url)
      break
    case 'apifox':
      ui.openApifox(item.url)
      break
  }
}

export function useRecordRecentWork(projects: Project[], tasks?: TapdItem[]) {
  const projectId = useUi((s) => s.projectId)
  const taskKey = useUi((s) => s.workspace === 'tasks' && !s.settingsOpen && s.taskTab === 'tapd' ? s.taskKey : null)
  const name = projects.find((project) => project.id === projectId)?.name
  const taskTitle = tasks?.find((task) => task.key === taskKey)?.title
  useEffect(() => {
    if (projectId && name) useRecentWork.getState().record({ kind: 'project', id: projectId, title: name })
  }, [projectId, name])
  useEffect(() => {
    if (taskKey) useRecentWork.getState().record({ kind: 'tapd', id: taskKey, title: taskTitle })
  }, [taskKey, taskTitle])
}
