import { describe, expect, it } from 'vitest'
import {
  assistantView,
  clampWorkspaceSplit,
  clearProject,
  clickProject,
  closeMulticaWorkspace,
  closeSettings,
  closeWorkspace,
  escapeWorkspace,
  focusProject,
  isWorkspaceOpened,
  loadWorkspaceSplit,
  multicaEntryBack,
  openSettings,
  openWorkspace,
  showOverview,
  toggleSettings,
  toggleWorkspace,
  toolbarActive,
  workspaceCompact,
  workspaceOverlay,
  type WorkspaceNav
} from '../shared/workspaceNav'

const base: WorkspaceNav = { projectId: 'repo-a', workspace: null, openedWorkspaces: [], settingsOpen: false }

describe('workspace navigation', () => {
  it('opens a workspace without dropping the project', () => {
    expect(openWorkspace(base, 'tasks')).toEqual({
      projectId: 'repo-a',
      workspace: 'tasks',
      openedWorkspaces: ['tasks'],
      settingsOpen: false
    })
  })

  it('keeps the same workspace open when asked again', () => {
    const open = openWorkspace(base, 'tasks')
    expect(openWorkspace(open, 'tasks')).toEqual(open)
  })

  it('keeps previously opened workspaces alive when switching or closing', () => {
    const first = openWorkspace(base, 'tasks')
    const second = toggleWorkspace(first, 'apifox')
    expect(second).toEqual({
      projectId: 'repo-a',
      workspace: 'apifox',
      openedWorkspaces: ['tasks', 'apifox'],
      settingsOpen: false
    })
    const switchedBack = toggleWorkspace(second, 'tasks')
    expect(switchedBack.workspace).toBe('tasks')
    expect(switchedBack.openedWorkspaces).toEqual(['tasks', 'apifox'])

    const hidden = toggleWorkspace(switchedBack, 'tasks')
    expect(hidden).toEqual({
      projectId: 'repo-a',
      workspace: null,
      openedWorkspaces: ['tasks', 'apifox'],
      settingsOpen: false
    })
    expect(isWorkspaceOpened(hidden, 'tasks')).toBe(true)
    expect(isWorkspaceOpened(hidden, 'apifox')).toBe(true)
    expect(isWorkspaceOpened(hidden, 'reports')).toBe(false)
  })

  it('closes settings when a workspace is opened', () => {
    expect(openWorkspace({ ...base, settingsOpen: true, workspace: 'reports', openedWorkspaces: ['reports'] }, 'multica')).toEqual({
      projectId: 'repo-a',
      workspace: 'multica',
      openedWorkspaces: ['reports', 'multica'],
      settingsOpen: false
    })
  })

  it('closes the workspace when its toolbar button is pressed again', () => {
    const open = openWorkspace(base, 'tasks')
    expect(toggleWorkspace(open, 'tasks')).toEqual({ ...base, openedWorkspaces: ['tasks'] })
  })

  it('switches the workspace when another toolbar button is pressed', () => {
    expect(toggleWorkspace(openWorkspace(base, 'tasks'), 'multica').workspace).toBe('multica')
  })

  it('reveals the workspace instead of closing it while settings covers the stage', () => {
    const covered: WorkspaceNav = { projectId: 'repo-a', workspace: 'tasks', openedWorkspaces: ['tasks'], settingsOpen: true }
    expect(toggleWorkspace(covered, 'tasks')).toEqual({
      projectId: 'repo-a',
      workspace: 'tasks',
      openedWorkspaces: ['tasks'],
      settingsOpen: false
    })
    expect(toggleWorkspace(covered, 'knowledge').workspace).toBe('knowledge')
  })

  it('focuses a project and closes the active workspace while keeping opened tabs warm', () => {
    const open = openWorkspace(base, 'tasks')
    expect(focusProject(open, 'repo-b')).toEqual({
      projectId: 'repo-b',
      workspace: null,
      openedWorkspaces: ['tasks'],
      settingsOpen: false
    })
  })

  it('closes settings when focusing a project', () => {
    expect(focusProject({ ...base, settingsOpen: true }, 'repo-b').settingsOpen).toBe(false)
  })

  it('closes the workspace and reveals the project when the selected project is clicked', () => {
    const open = openWorkspace(base, 'multica')
    expect(clickProject(open, 'repo-a')).toEqual({
      projectId: 'repo-a',
      workspace: null,
      openedWorkspaces: ['multica'],
      settingsOpen: false
    })
  })

  it('switches to the clicked project and closes the workspace when a different project is clicked', () => {
    const open = openWorkspace(base, 'multica')
    expect(clickProject(open, 'repo-b')).toEqual({
      projectId: 'repo-b',
      workspace: null,
      openedWorkspaces: ['multica'],
      settingsOpen: false
    })
  })

  it('closes settings and workspace when the selected project is clicked', () => {
    const covered: WorkspaceNav = { projectId: 'repo-a', workspace: 'tasks', openedWorkspaces: ['tasks'], settingsOpen: true }
    expect(clickProject(covered, 'repo-a')).toEqual({
      projectId: 'repo-a',
      workspace: null,
      openedWorkspaces: ['tasks'],
      settingsOpen: false
    })
  })

  it('leaves the nav alone when the selected project is clicked with nothing else open', () => {
    expect(clickProject(base, 'repo-a')).toEqual(base)
  })

  it('clears project and visible workspace from overview while keeping opened tabs warm', () => {
    const busy: WorkspaceNav = { projectId: 'repo-a', workspace: 'reports', openedWorkspaces: ['tasks', 'reports'], settingsOpen: true }
    expect(showOverview(busy)).toEqual({
      projectId: null,
      workspace: null,
      openedWorkspaces: ['tasks', 'reports'],
      settingsOpen: false
    })
  })

  it('drops only the project when the current repo is removed', () => {
    const open = openWorkspace(base, 'tasks')
    expect(clearProject(open)).toEqual({
      projectId: null,
      workspace: 'tasks',
      openedWorkspaces: ['tasks'],
      settingsOpen: false
    })
  })

  it('covers and uncovers settings without touching the stage', () => {
    const open = openWorkspace(base, 'bookmarks')
    expect(openSettings(open)).toEqual({ ...open, settingsOpen: true })
    expect(closeSettings(openSettings(open))).toEqual(open)
    expect(toggleSettings(open).settingsOpen).toBe(true)
    expect(toggleSettings(openSettings(open))).toEqual(open)
  })

  it('closes the workspace on escape only when it is the visible layer', () => {
    const open = openWorkspace(base, 'tasks')
    expect(escapeWorkspace(open)).toEqual({ ...base, openedWorkspaces: ['tasks'] })
    expect(escapeWorkspace({ ...open, settingsOpen: true })).toEqual({ ...open, settingsOpen: true })
    expect(escapeWorkspace(base)).toEqual(base)
  })

  it('returns to the workspace multica was opened from', () => {
    const tasks = openWorkspace(base, 'tasks')
    const fromTasks = openWorkspace(tasks, 'multica')
    expect(closeMulticaWorkspace(fromTasks, 'tasks').workspace).toBe('tasks')
    expect(escapeWorkspace(fromTasks, 'tasks').workspace).toBe('tasks')

    const reports = openWorkspace(base, 'reports')
    const fromReports = openWorkspace(reports, 'multica')
    expect(closeMulticaWorkspace(fromReports, 'reports').workspace).toBe('reports')
    expect(escapeWorkspace(fromReports, 'reports').workspace).toBe('reports')
  })

  it('remembers the page multica covered and keeps it while staying on multica', () => {
    expect(multicaEntryBack('tasks', null, 'multica')).toBe('tasks')
    expect(multicaEntryBack('reports', null, 'multica')).toBe('reports')
    expect(multicaEntryBack(null, null, 'multica')).toBeNull()
    expect(multicaEntryBack('multica', 'reports', 'multica')).toBe('reports')
    expect(multicaEntryBack('multica', 'tasks', 'knowledge')).toBeNull()
  })

  it('closes multica outright when it was not opened from another workspace', () => {
    const multica = openWorkspace(base, 'multica')
    expect(closeMulticaWorkspace(multica, null)).toEqual({ ...base, openedWorkspaces: ['multica'] })
    expect(escapeWorkspace(multica)).toEqual({ ...base, openedWorkspaces: ['multica'] })
    expect(escapeWorkspace({ ...multica, settingsOpen: true }, 'tasks')).toEqual({ ...multica, settingsOpen: true })
  })

  it('describes the visible page and still knows the project', () => {
    expect(assistantView(base)).toBe('project')
    expect(assistantView(openWorkspace(base, 'tasks'))).toBe('tasks')
    expect(assistantView(openWorkspace(base, 'apifox'))).toBe('apifox')
    expect(assistantView({ projectId: null, workspace: null, openedWorkspaces: [], settingsOpen: false })).toBe('overview')
    expect(assistantView({ ...base, settingsOpen: true })).toBe('settings')
  })

  it('highlights overview, the open workspace, and settings on separate axes', () => {
    const open = openWorkspace(base, 'tasks')
    expect(toolbarActive(open, 'tasks')).toBe(true)
    expect(toolbarActive(open, 'overview')).toBe(false)
    expect(toolbarActive(open, 'multica')).toBe(false)
    expect(toolbarActive({ ...open, settingsOpen: true }, 'tasks')).toBe(false)
    expect(toolbarActive({ ...open, settingsOpen: true }, 'settings')).toBe(true)
    const multica = openWorkspace(open, 'multica')
    expect(toolbarActive(multica, 'multica')).toBe(true)
    expect(toolbarActive(multica, 'tasks')).toBe(false)
    const apifox = openWorkspace(multica, 'apifox')
    expect(toolbarActive(apifox, 'apifox')).toBe(true)
    expect(toolbarActive(apifox, 'multica')).toBe(false)
    expect(toolbarActive({ projectId: null, workspace: null, openedWorkspaces: [], settingsOpen: false }, 'overview')).toBe(true)
    expect(toolbarActive({ projectId: null, workspace: 'tasks', openedWorkspaces: ['tasks'], settingsOpen: false }, 'overview')).toBe(false)
  })
})

describe('workspace layout', () => {
  it('splits at 980px and covers the stage below that', () => {
    expect(workspaceOverlay(980)).toBe(false)
    expect(workspaceOverlay(979)).toBe(true)
  })

  it('uses a drill-in layout for a narrow pane and for the cover layer', () => {
    expect(workspaceCompact(760, false)).toBe(false)
    expect(workspaceCompact(759, false)).toBe(true)
    expect(workspaceCompact(900, true)).toBe(true)
  })

  it('keeps the split ratio between 32% and 50%', () => {
    expect(clampWorkspaceSplit(0.4)).toBe(0.4)
    expect(clampWorkspaceSplit(0.1)).toBe(0.32)
    expect(clampWorkspaceSplit(0.9)).toBe(0.5)
    expect(clampWorkspaceSplit(Number.NaN)).toBe(0.4)
    expect(loadWorkspaceSplit(null)).toBe(0.4)
    expect(loadWorkspaceSplit('0.35')).toBe(0.35)
    expect(loadWorkspaceSplit('nope')).toBe(0.4)
  })

  it('closes a workspace without changing the project', () => {
    expect(closeWorkspace(openWorkspace(base, 'knowledge'))).toEqual({
      ...base,
      openedWorkspaces: ['knowledge']
    })
  })
})
