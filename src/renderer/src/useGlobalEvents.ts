import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { MulticaIssueDetail, MulticaWebProjects, RegistryResult, ReleaseJob, ShellOutputEvent } from '../../shared/types'
import { extractLocalUrl } from '../../core/runner/localUrl'
import { api, unwrap } from './api'
import { formatBytes } from './format'
import { qk } from './queries'
import { useReleases } from './stores/releases'
import { useAgentChats } from './stores/agentChats'
import { useKnowledge } from './stores/knowledge'
import { useRecentWork } from './stores/recentWork'
import { useReport } from './stores/report'
import { useRuns } from './stores/runs'
import { useShells } from './stores/shells'
import { toast } from './stores/toast'
import { useUi } from './stores/ui'
import { skipNextProjectLink } from './useMulticaProjectLink'
import { ensureTerminal, writeTerminal } from './terminals'

function onReleaseFinished(qc: QueryClient, job: ReleaseJob): void {
  const name =
    qc.getQueryData<RegistryResult>(qk.registry)?.projects.find((p) => p.id === job.projectId)?.name ?? job.projectId
  const size = job.packageSize !== undefined ? ` · 包大小 ${formatBytes(job.packageSize)}` : ''
  if (job.status === 'ok') {
    toast.success(job.action === 'preview' ? `${name}：预览二维码已生成${size}` : `${name}：已上传 ${job.upload?.version}${size}`)
  } else if (job.status === 'failed' && job.error) {
    toast.failure(`${name}：${job.error.message}`, job.error.detail)
  }
  qc.invalidateQueries({ queryKey: qk.releaseInfo(job.projectId) })
  if (job.action === 'upload' && job.status === 'ok') qc.invalidateQueries({ queryKey: qk.prefs })
}

export function useGlobalEvents(): void {
  const qc = useQueryClient()

  useEffect(() => {
    const runs = useRuns.getState
    let shellReady = false
    const shellQueue: ShellOutputEvent[] = []
    const shellSeq = new Map<string, number>()
    const applyShellOutput = (event: ShellOutputEvent) => {
      const seen = shellSeq.get(event.id) ?? 0
      if (event.seq <= seen) return
      shellSeq.set(event.id, event.seq)
      ensureTerminal(event.id, true)
      writeTerminal(event.id, event.chunk)
    }
    const restoreShells = async () => {
      try {
        const sessions = await unwrap(api.shell.list())
        for (const session of sessions) {
          ensureTerminal(session.id, true)
          const buf = await unwrap(api.shell.buffer(session.id))
          writeTerminal(session.id, buf.text)
          shellSeq.set(session.id, buf.seq)
          useShells.getState().upsert(session)
        }
      } catch {
        // 主进程还没有终端时忽略
      } finally {
        shellReady = true
        for (const event of shellQueue) applyShellOutput(event)
        shellQueue.length = 0
      }
    }
    const offs = [
      api.on.registryChanged(() => {
        qc.invalidateQueries({ queryKey: qk.registry })
        qc.invalidateQueries({ queryKey: qk.status })
      }),
      api.on.runnerStarted((session) => {
        runs().upsert(session)
        runs().setActive(session.runId)
        const name =
          qc.getQueryData<RegistryResult>(qk.registry)?.projects.find((p) => p.id === session.projectId)?.name ?? session.projectId
        useUi.getState().openTab({
          kind: 'run',
          title: `${name}:${session.script}`,
          runId: session.runId,
          projectId: session.projectId
        })
      }),
      api.on.runnerOutput((e) => {
        writeTerminal(e.runId, e.chunk)
        const url = extractLocalUrl(e.chunk)
        if (url) runs().setUrl(e.runId, url)
      }),
      api.on.runnerExit((e) => {
        const s = runs().sessions[e.runId]
        const stoppedByUser = Boolean(runs().stoppedByUser[e.runId])
        runs().markExited(e.runId, e.exitCode)
        if (s && e.exitCode !== 0 && e.exitCode !== null && !stoppedByUser) {
          const name =
            qc.getQueryData<RegistryResult>(qk.registry)?.projects.find((p) => p.id === s.projectId)?.name ?? s.projectId
          toast.failure(`脚本异常退出：${name}:${s.script}`, `退出码 ${e.exitCode}`)
        }
      }),
      api.on.shellOutput((event) => {
        if (!shellReady) {
          shellQueue.push(event)
          return
        }
        applyShellOutput(event)
      }),
      api.on.shellExit((event) => useShells.getState().markExited(event.id, event.exitCode)),
      api.on.tapdUpdated((board) => qc.setQueryData(qk.tapdBoard, board)),
      api.on.tapdFocus((key) => {
        useUi.getState().openWorkspace('tasks')
        useUi.getState().setTaskKey(key)
      }),
      api.on.reportProgress((text) => useReport.getState().setProgress(text)),
      api.on.knowledgeProgress((text) => useKnowledge.getState().setProgress(text)),
      api.on.multicaOpen((url) => useUi.getState().openMultica(url)),
      api.on.apifoxOpen((url) => useUi.getState().openApifox(url)),
      api.on.apifoxPage((page) => useUi.getState().setApifoxPage(page.url, page.title)),
      api.on.apifoxApi((api) => useUi.getState().setApifoxApi(api)),
      api.on.multicaProject((projectId) => {
        const web = qc
          .getQueriesData<MulticaWebProjects>({ queryKey: qk.multicaWeb })
          .map((entry) => entry[1])
          .find((data) => data?.projects.some((project) => project.id === projectId))
        const repoId = web?.projects.find((project) => project.id === projectId)?.repoId
        if (!repoId || useUi.getState().projectId === repoId) return
        const repo = qc.getQueryData<RegistryResult>(qk.registry)?.projects.find((project) => project.id === repoId)
        if (!repo?.available) return
        skipNextProjectLink()
        useUi.getState().focusProject(repoId)
      }),
      api.on.multicaIssue(({ identifier, url }) => {
        const ui = useUi.getState()
        if (identifier && ui.workspace === 'multica' && !ui.settingsOpen) {
          const detail = qc.getQueryData<MulticaIssueDetail>(qk.multicaIssue(identifier, new URL(url).origin))
          useRecentWork.getState().record({ kind: 'multica', id: identifier, url, title: detail?.issue.title })
        }
        if (ui.issueId !== identifier) ui.setIssueId(identifier)
      }),
      api.on.reportOpen((kind) => {
        useReport.getState().open(kind)
        useUi.getState().openWorkspace('reports')
      }),
      api.on.releaseChanged((job) => {
        const prev = useReleases.getState().upsert(job)
        const wasRunning = !prev || prev.jobId !== job.jobId || prev.status === 'running'
        if (wasRunning && job.status !== 'running') onReleaseFinished(qc, job)
      }),
      api.on.agentEvent((event) => useAgentChats.getState().applyEvent(event))
    ]

    unwrap(api.agent.list())
      .then((sessions) => sessions.forEach((s) => useAgentChats.getState().upsert(s)))
      .catch(() => undefined)

    // 界面重新加载后恢复主进程中仍存在的运行实例
    unwrap(api.runner.list())
      .then(async (sessions) => {
        for (const s of sessions) {
          if (runs().sessions[s.runId]) continue
          runs().upsert(s)
          const buf = await unwrap(api.runner.buffer(s.runId))
          writeTerminal(s.runId, buf)
          if (s.status === 'running') {
            const url = extractLocalUrl(buf)
            if (url) runs().setUrl(s.runId, url)
          }
        }
        if (!runs().active && sessions.length) runs().setActive(sessions[sessions.length - 1].runId)
      })
      .catch(() => undefined)
    unwrap(api.release.list())
      .then((jobs) => jobs.forEach((j) => useReleases.getState().upsert(j)))
      .catch(() => undefined)
    void restoreShells()

    return () => offs.forEach((off) => off())
  }, [qc])
}
