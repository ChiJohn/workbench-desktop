import { useEffect, useRef } from 'react'
import { MainStage } from './components/MainStage'
import { ProjectList } from './components/ProjectList'
import { ProjectDialog } from './components/ProjectDialog'
import { StickyNote } from './components/StickyNote'
import { AssistantDock } from './components/AssistantDock'
import { Toasts } from './components/Toasts'
import { Toolbar } from './components/Toolbar'
import { ApiError } from './api'
import { useApifoxStatus, useCnbStatus, useCnbSummary, usePrefs, useRegistry, useStatusAll, useTapdBoard, useTapdStatus } from './queries'
import { DepositDialog } from './components/DepositDialog'
import { CommandPalette } from './components/CommandPalette'
import { VaultSearchDialog } from './components/VaultSearchDialog'
import { useUi } from './stores/ui'
import { useGlobalEvents } from './useGlobalEvents'
import { useMulticaProjectLink } from './useMulticaProjectLink'
import { useRecordRecentWork } from './recentWork'

export function App() {
  useGlobalEvents()
  useMulticaProjectLink()
  const sidebarCollapsed = useUi((s) => s.sidebarCollapsed)
  const registry = useRegistry()
  const prefs = usePrefs()
  const tapdStatus = useTapdStatus()
  const apifoxStatus = useApifoxStatus()
  const cnbStatus = useCnbStatus()
  const cnbSummary = useCnbSummary(Boolean(cnbStatus.data?.hasToken))
  const board = useTapdBoard(Boolean(tapdStatus.data?.hasToken))
  const projects = registry.data?.projects ?? []
  useRecordRecentWork(projects, board.data?.items)
  const status = useStatusAll(projects.length > 0)
  const openedSetup = useRef(false)

  useEffect(() => {
    if (openedSetup.current) return
    if (!(registry.error instanceof ApiError) || registry.error.code !== 'MAP_NOT_FOUND') return
    openedSetup.current = true
    useUi.getState().openSettings()
  }, [registry.error])

  return (
    <div className={`app app-orca${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <Toolbar projects={projects} />
      <ProjectList projects={projects} status={status.data} prefs={prefs.data} taskCount={board.data?.items.length} />
      <MainStage
        coveredByTerminal={false}
        projects={projects}
        registry={registry.data}
        registryLoading={registry.isLoading}
        registryFetching={registry.isFetching}
        registryError={registry.error}
        prefs={prefs.data}
        status={status.data}
        tapdStatus={tapdStatus.data}
        apifoxStatus={apifoxStatus.data}
        cnbStatus={cnbStatus.data}
        board={board}
        builds={cnbStatus.data?.hasToken ? cnbSummary.data : undefined}
        statusLoading={status.isFetching}
      />
      <DepositDialog projects={projects} />
      <ProjectDialog projects={projects} codeRoot={prefs.data?.codeRoot} />
      <CommandPalette projects={projects} prefs={prefs.data} tapdItems={board.data?.items} />
      <VaultSearchDialog />
      <StickyNote prefs={prefs.data} />
      <AssistantDock />
      <Toasts />
    </div>
  )
}