import { describe, expect, it } from 'vitest'
import { readRecentWork, recordRecentWork, recentWorkKey, type RecentWork } from '../shared/recentWork'
import { openRecentWork } from '../renderer/src/recentWork'
import { useUi } from '../renderer/src/stores/ui'

const project = { kind: 'project', id: 'repo', title: '项目' } as const
const task = { kind: 'tapd', id: 'story:123', title: '需求' } as const

describe('recent work', () => {
  it('moves an opened item to the front without duplicating it or dropping its title', () => {
    expect(recordRecentWork([task, project], { kind: 'project', id: project.id })).toEqual([project, task])
  })

  it('keeps only the latest 20 items', () => {
    const items: RecentWork[] = Array.from({ length: 20 }, (_, i) => ({ kind: 'project', id: String(i) }))
    expect(recordRecentWork(items, task)).toEqual([task, ...items.slice(0, 19)])
  })

  it('distinguishes Multica sites and workspaces, but ignores the current tab', () => {
    const issue = { kind: 'multica', id: 'JINB-1', url: 'http://localhost:3000/jinbi/issues/JINB-1' } as const
    expect(recentWorkKey(issue)).toBe(recentWorkKey({ ...issue, url: `${issue.url}?tab=activity` }))
    expect(recentWorkKey(issue)).not.toBe(recentWorkKey({ ...issue, url: issue.url.replace('jinbi', 'other') }))
    expect(recentWorkKey(issue)).not.toBe(recentWorkKey({ ...issue, url: issue.url.replace('http://localhost:3000', 'https://multica.ai') }))
  })

  it('deduplicates Apifox path and hash routes for the same endpoint', () => {
    const item = { kind: 'apifox', id: '2', url: 'https://apifox-web.evertro.tech/project/1/apis/api-2' } as const
    expect(recentWorkKey(item)).toBe(recentWorkKey({ ...item, url: item.url.replace('/project', '/#/project') }))
  })

  it('restores valid local history and ignores invalid or duplicate records', () => {
    expect(readRecentWork(JSON.stringify([project, project, task, { kind: 'multica', id: 'JINB-1', url: 'javascript:alert(1)' }]))).toEqual([project, task])
    expect(readRecentWork('{')).toEqual([])
  })

  it('reopens a TAPD task even when the self-created tasks tab was selected', () => {
    useUi.getState().setTaskTab('local')
    openRecentWork(task)
    expect(useUi.getState()).toMatchObject({ workspace: 'tasks', taskTab: 'tapd', taskKey: task.id })
  })

  it('reopens the stored issue and API addresses, then brings the project to the foreground', () => {
    const url = 'https://multica.ai/other/issues/JINB-1'
    openRecentWork({ kind: 'multica', id: 'JINB-1', url })
    expect(useUi.getState()).toMatchObject({ workspace: 'multica', issueId: 'JINB-1', multicaUrl: url })

    const apiUrl = 'https://apifox-web.evertro.tech/#/project/1/apis/api-2'
    openRecentWork({ kind: 'apifox', id: '2', url: apiUrl })
    expect(useUi.getState()).toMatchObject({ workspace: 'apifox', apifoxUrl: apiUrl })

    openRecentWork(project)
    expect(useUi.getState()).toMatchObject({ workspace: null, projectId: project.id })
  })
})
