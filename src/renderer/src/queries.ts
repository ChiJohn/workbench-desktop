import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { StatusMap } from '../../shared/ipc'
import { isEmbeddableMulticaUrl, multicaIssuePage, normalizeMulticaWebUrl } from '../../shared/multicaWeb'
import type { LinkedClose, OpenerKind, PrefsPatch, Project, ReleaseRequest, ReportKind, ReportRange } from '../../shared/types'
import { api, unwrap } from './api'
import { useReleases } from './stores/releases'
import { useRuns } from './stores/runs'
import { toast } from './stores/toast'
import { useUi } from './stores/ui'

export const qk = {
  registry: ['registry'] as const,
  status: ['status'] as const,
  prefs: ['prefs'] as const,
  branches: (id: string) => ['branches', id] as const,
  scripts: (id: string) => ['scripts', id] as const,
  releaseInfo: (id: string) => ['releaseInfo', id] as const,
  tapdStatus: ['tapdStatus'] as const,
  apifoxStatus: ['apifoxStatus'] as const,
  cnbStatus: ['cnbStatus'] as const,
  cnbSummary: ['cnbSummary'] as const,
  cnbList: (id: string) => ['cnbList', id] as const,
  cnbTriggers: (id: string, branch: string) => ['cnbTriggers', id, branch] as const,
  align: (key: string) => ['align', key] as const,
  tapdBoard: ['tapdBoard'] as const,
  tapdDetail: (key: string) => ['tapdDetail', key] as const,
  terminalBinding: (key: string) => ['terminalBinding', key] as const,
  terminalTargets: (id: string, key?: string) => ['terminalTargets', id, key ?? ''] as const,
  multica: ['multica'] as const,
  multicaWeb: ['multicaWeb'] as const,
  multicaLocal: ['multicaLocal'] as const,
  multicaWebIssues: (origin = '') => ['multicaWebIssues', origin] as const,
  multicaIssue: (id: string, origin = '') => ['multicaIssue', id, origin] as const,
  multicaByTapd: (key: string) => ['multicaByTapd', key] as const,
  gitChanges: (id: string) => ['gitChanges', id] as const,
  gitDiff: (id: string, path: string) => ['gitDiff', id, path] as const,
  gitStashes: (id: string) => ['gitStashes', id] as const,
  worktrees: (id: string) => ['worktrees', id] as const,
  report: (kind: ReportKind, range: ReportRange) => ['report', kind, range.start, range.end] as const
}

export function useMulticaOverview() {
  return useQuery({
    queryKey: qk.multica,
    queryFn: () => unwrap(api.multica.overview(false)),
    refetchInterval: 60_000,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export function useTerminalBinding(key?: string) {
  return useQuery({
    queryKey: qk.terminalBinding(key ?? ''),
    queryFn: () => unwrap(api.tapd.terminalBinding(key as string)),
    enabled: Boolean(key),
    retry: false
  })
}

export function useMulticaLocalCatalog(enabled = true) {
  return useQuery({
    queryKey: qk.multicaLocal,
    queryFn: () => unwrap(api.multica.localCatalog()),
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export function useMulticaWebProjects(pageUrl?: string) {
  const origin = multicaPageOrigin(pageUrl)
  return useQuery({
    queryKey: [...qk.multicaWeb, origin],
    queryFn: () => unwrap(api.multica.webProjects(pageUrl)),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export function useMulticaWebIssues(pageUrl?: string) {
  const origin = multicaPageOrigin(pageUrl)
  return useQuery({
    queryKey: qk.multicaWebIssues(origin),
    queryFn: () => unwrap(api.multica.webIssues(pageUrl)),
    enabled: Boolean(pageUrl),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export async function refreshMultica(qc: QueryClient, force: boolean): Promise<void> {
  try {
    qc.setQueryData(qk.multica, await unwrap(api.multica.overview(force)))
  } catch (e) {
    toast.error(e, '刷新 multica 失败')
  }
  void qc.invalidateQueries({ queryKey: qk.multicaWeb })
  void qc.invalidateQueries({ queryKey: ['multicaWebIssues'] })
}

function multicaPageOrigin(pageUrl?: string | null): string {
  if (!pageUrl) return ''
  try {
    return new URL(pageUrl).origin
  } catch {
    return ''
  }
}

/** 侧栏要读的那一页。还没指定地址时用设置里的网页地址。 */
export function useMulticaPageUrl(): string {
  const url = useUi((s) => s.multicaUrl)
  const prefs = usePrefs()
  return url || normalizeMulticaWebUrl(prefs.data?.multica?.webUrl)
}

export function useMulticaIssue(id: string | null, pageUrl?: string) {
  const origin = multicaPageOrigin(pageUrl)
  return useQuery({
    queryKey: qk.multicaIssue(id ?? '', origin),
    queryFn: () => unwrap(api.multica.issue(id as string, pageUrl)),
    enabled: Boolean(id),
    retry: false
  })
}

export function useOpenMulticaIssue(): (identifier: string, issueUrl?: string) => void {
  const pageUrl = useMulticaPageUrl()
  const web = useMulticaWebProjects(pageUrl)
  const slug = web.data?.slug
  return (identifier, issueUrl) => {
    const page = issueUrl && isEmbeddableMulticaUrl(issueUrl) ? issueUrl : multicaIssuePage(pageUrl, identifier, slug)
    useUi.getState().openIssue(identifier, page)
  }
}

export function useMulticaByTapd(key: string) {
  return useQuery({ queryKey: qk.multicaByTapd(key), queryFn: () => unwrap(api.multica.findByTapd(key)), retry: false })
}

export function useGitChanges(id: string | null) {
  return useQuery({
    queryKey: qk.gitChanges(id ?? ''),
    queryFn: () => unwrap(api.git.changes(id as string)),
    enabled: Boolean(id),
    retry: false
  })
}

export function useGitDiff(id: string, path: string | null) {
  return useQuery({
    queryKey: qk.gitDiff(id, path ?? ''),
    queryFn: () => unwrap(api.git.diff(id, path as string)),
    enabled: Boolean(path),
    retry: false
  })
}

export function useGitStashes(id: string | null, enabled = true) {
  return useQuery({
    queryKey: qk.gitStashes(id ?? ''),
    queryFn: () => unwrap(api.git.stashes(id as string)),
    enabled: Boolean(id) && enabled,
    retry: false
  })
}

/** 收集较慢且读取多个外部系统，只在切换时间段或手动「重新收集」时拉取 */
export function useReportMaterial(kind: ReportKind, range: ReportRange) {
  return useQuery({
    queryKey: qk.report(kind, range),
    queryFn: () => unwrap(api.report.collect(kind, range)),
    staleTime: Infinity,
    retry: false
  })
}

export function useTapdStatus() {
  return useQuery({ queryKey: qk.tapdStatus, queryFn: () => unwrap(api.tapd.status()) })
}

export function useApifoxStatus() {
  return useQuery({ queryKey: qk.apifoxStatus, queryFn: () => unwrap(api.apifox.status()) })
}

export function useCnbStatus() {
  return useQuery({ queryKey: qk.cnbStatus, queryFn: () => unwrap(api.cnb.status()) })
}

export function useCnbSummary(enabled: boolean) {
  return useQuery({
    queryKey: qk.cnbSummary,
    queryFn: () => unwrap(api.cnb.summary()),
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export function useTapdBoard(enabled: boolean) {
  return useQuery({
    queryKey: qk.tapdBoard,
    queryFn: () => unwrap(api.tapd.board(false)),
    enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false
  })
}

export async function refreshTapdBoard(qc: QueryClient, force: boolean): Promise<void> {
  try {
    qc.setQueryData(qk.tapdBoard, await unwrap(api.tapd.board(force)))
  } catch (e) {
    toast.error(e, '刷新 TAPD 失败')
  }
}

export function useTapdDetail(key: string | null) {
  return useQuery({
    queryKey: qk.tapdDetail(key ?? ''),
    queryFn: () => unwrap(api.tapd.detail(key as string)),
    enabled: Boolean(key),
    retry: false
  })
}

export function useReleaseInfo(id: string) {
  return useQuery({ queryKey: qk.releaseInfo(id), queryFn: () => unwrap(api.release.info(id)) })
}

export async function startRelease(req: ReleaseRequest): Promise<boolean> {
  try {
    useReleases.getState().upsert(await unwrap(api.release.start(req)))
    return true
  } catch (e) {
    toast.error(e, req.action === 'preview' ? '预览失败' : '上传失败')
    return false
  }
}

export async function cancelRelease(jobId: string): Promise<void> {
  try {
    await unwrap(api.release.cancel(jobId))
  } catch (e) {
    toast.error(e, '取消失败')
  }
}

export function useRegistry() {
  return useQuery({ queryKey: qk.registry, queryFn: () => unwrap(api.registry.list()) })
}

export function useHostTools(enabled: boolean) {
  return useQuery({ queryKey: ['hostTools'], queryFn: () => unwrap(api.app.hostTools()), enabled, staleTime: 60_000 })
}

export async function noteLinkedClose(qc: QueryClient, close: LinkedClose): Promise<void> {
  if (close.identifier) toast.success(`${close.identifier} 已标为完成`)
  if (close.warning) toast.failure('关联的 Multica 没有标为完成', close.warning)
  if (!close.identifier) return
  await qc.invalidateQueries({ queryKey: ['multicaWebIssues'] })
  await qc.invalidateQueries({ queryKey: ['multicaByTapd'] })
}

export function useStatusAll(enabled: boolean) {
  return useQuery({
    queryKey: qk.status,
    queryFn: () => unwrap(api.git.statusAll()),
    refetchInterval: 60_000,
    enabled
  })
}

export function usePrefs() {
  return useQuery({ queryKey: qk.prefs, queryFn: () => unwrap(api.settings.get()) })
}

export function useScripts(id: string) {
  return useQuery({ queryKey: qk.scripts(id), queryFn: () => unwrap(api.runner.scripts(id)) })
}

export function useWorktrees(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: qk.worktrees(id ?? ''),
    queryFn: () => unwrap(api.git.worktrees(id ?? '')),
    enabled: Boolean(id) && enabled
  })
}

/** 切换项目正在查看的工作树。空路径回到登记的仓库目录。 */
export async function selectWorktree(qc: QueryClient, projectId: string, path: string | null): Promise<void> {
  const prefs = await unwrap(api.settings.set({ repos: { [projectId]: { worktreePath: path ?? '' } } }))
  qc.setQueryData(qk.prefs, prefs)
  await refreshWorktreeView(qc, projectId)
}

export async function refreshWorktreeView(qc: QueryClient, projectId: string): Promise<void> {
  await refreshStatus(qc, projectId)
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['terminalTargets', projectId] }),
    qc.invalidateQueries({ queryKey: qk.branches(projectId) }),
    qc.invalidateQueries({ queryKey: qk.gitChanges(projectId) }),
    qc.invalidateQueries({ queryKey: qk.gitStashes(projectId) }),
    qc.invalidateQueries({ queryKey: qk.cnbList(projectId) }),
    qc.invalidateQueries({ queryKey: ['cnbTriggers', projectId] }),
    qc.invalidateQueries({ queryKey: qk.releaseInfo(projectId) }),
    qc.invalidateQueries({ queryKey: qk.scripts(projectId) }),
    qc.invalidateQueries({ queryKey: ['gitHistory', projectId] }),
    qc.invalidateQueries({ queryKey: ['gitHistoryRefs', projectId] }),
    qc.invalidateQueries({ queryKey: ['projectFiles', projectId] }),
    qc.invalidateQueries({ queryKey: ['projectFilePreview', projectId] })
  ])
}

export function useBranches(id: string, enabled: boolean) {
  return useQuery({ queryKey: qk.branches(id), queryFn: () => unwrap(api.git.branches(id)), enabled })
}

/** 只刷新单个仓库的状态并合并进总览缓存，避免一次操作触发全量刷新 */
export async function refreshStatus(qc: QueryClient, id: string): Promise<void> {
  const result = await api.git.status(id)
  qc.setQueryData<StatusMap>(qk.status, (prev) => ({ ...prev, [id]: result }))
}

type GitAction =
  | { kind: 'pull' | 'fetch' | 'push'; id: string }
  | { kind: 'checkout'; id: string; branch: string }
  | { kind: 'createBranch'; id: string; branch: string; startPoint: string }
  | { kind: 'merge'; id: string; source: string; target: string }

const ACTION_LABELS: Record<GitAction['kind'], string> = {
  pull: 'pull',
  push: 'push',
  fetch: 'fetch',
  checkout: '切换分支',
  createBranch: '新建分支',
  merge: '合并分支'
}

export function useGitAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (a: GitAction) => {
      switch (a.kind) {
        case 'pull':
          return unwrap(api.git.pull(a.id))
        case 'push':
          return unwrap(api.git.push(a.id))
        case 'fetch':
          return unwrap(api.git.fetch(a.id))
        case 'checkout':
          return unwrap(api.git.checkout(a.id, a.branch))
        case 'createBranch':
          return unwrap(api.git.createBranch(a.id, a.branch, a.startPoint))
        case 'merge':
          return unwrap(api.git.merge(a.id, a.source, a.target))
      }
    },
    onSuccess: (_data, a) => toast.success(`${ACTION_LABELS[a.kind]}完成`),
    onError: (e, a) => toast.error(e, `${ACTION_LABELS[a.kind]}失败`),
    onSettled: async (_data, _err, a) => {
      await refreshStatus(qc, a.id)
      await qc.invalidateQueries({ queryKey: qk.branches(a.id) })
      await qc.invalidateQueries({ queryKey: ['gitHistory', a.id] })
      await qc.invalidateQueries({ queryKey: ['gitHistoryRefs', a.id] })
    }
  })
}

export function useFetchAll(projects: Project[]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.git.fetchAll()),
    onSuccess: (results) => {
      const entries = Object.entries(results)
      const failed = entries.filter(([, r]) => !r.ok)
      const name = (id: string) => projects.find((p) => p.id === id)?.name ?? id
      if (failed.length === 0) {
        toast.success(`全部 fetch 完成：${entries.length} 个仓库`)
      } else {
        toast.failure(
          `全部 fetch：成功 ${entries.length - failed.length}，失败 ${failed.length}`,
          failed.map(([id, r]) => `${name(id)}：${r.ok ? '' : r.error.message}`).join('\n')
        )
      }
    },
    onError: (e) => toast.error(e, '全部 fetch 失败'),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.status })
  })
}

export function useSavePrefs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: PrefsPatch) => unwrap(api.settings.set(patch)),
    onSuccess: (prefs) => qc.setQueryData(qk.prefs, prefs),
    onError: (e) => toast.error(e, '保存设置失败')
  })
}

export async function openWith(id: string, opener: OpenerKind): Promise<void> {
  try {
    await unwrap(api.launcher.open(id, opener))
  } catch (e) {
    toast.error(e, '打开失败')
  }
}

export async function openRemote(projectId: string): Promise<void> {
  try {
    const url = await unwrap(api.git.remoteWeb(projectId))
    if (!url) {
      toast.error(new Error('这个仓库没有可打开的远程地址'), '打开失败')
      return
    }
    await unwrap(api.app.openExternal(url))
  } catch (e) {
    toast.error(e, '打开失败')
  }
}

export async function startScript(projectId: string, script: string): Promise<void> {
  const runs = useRuns.getState()
  try {
    const session = await unwrap(api.runner.start(projectId, script))
    runs.upsert(session)
    runs.setActive(session.runId)
  } catch (e) {
    const existing = Object.values(runs.sessions).find(
      (s) => s.status === 'running' && s.projectId === projectId && s.script === script
    )
    if (existing) runs.setActive(existing.runId)
    else toast.error(e, `启动 ${script} 失败`)
  }
  useUi.getState().setLogOpen(true)
}

export async function stopScript(runId: string): Promise<void> {
  useRuns.getState().markStopping(runId)
  try {
    await unwrap(api.runner.stop(runId))
  } catch (e) {
    toast.error(e, '停止失败')
  }
}
