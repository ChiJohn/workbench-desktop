import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { buildGitGraphRows } from '../../../shared/gitGraph'
import type { StatusMap } from '../../../shared/ipc'
import type { BranchList, CommitFileChange, Prefs, Project, ProjectFileEntry, ReportWriter, WorktreeChange } from '../../../shared/types'
import { ApiError, api, unwrap } from '../api'
import { relativeTime } from '../format'
import { openRemote, qk, refreshStatus, useBranches, useGitAction, useGitChanges, useGitStashes } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { BranchSwitcher } from './BranchSwitcher'
import { IconBranch, IconFolder, IconRefresh, IconSparkles } from './Icons'
import { quoteForTerminal, statusBadge } from './ProjectFilesPanel'
import { ProjectOverviewPanel } from './ProjectOverviewPanel'
import { WRITER_OPTIONS } from './ReportsPage'
import { loadCommitWriter, saveCommitWriter } from './WorktreeCard'

const WIDTH_STORAGE_KEY = 'wb.contextWidth'
const DEFAULT_WIDTH = 328
const MIN_WIDTH = 260
const MAX_WIDTH = 540

const GRAPH_COLORS = [
  'var(--accent)',
  'var(--green)',
  'var(--yellow)',
  'var(--red)',
  '#7c6ef5',
  '#2c9ab7'
]

function clampWidth(value: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(value)))
}

function loadWidth(): number {
  try {
    const saved = Number(localStorage.getItem(WIDTH_STORAGE_KEY))
    return Number.isFinite(saved) && saved >= MIN_WIDTH ? clampWidth(saved) : DEFAULT_WIDTH
  } catch {
    return DEFAULT_WIDTH
  }
}

function splitFilePath(p: string): [string, string] {
  const norm = p.replace(/\\/g, '/')
  const idx = norm.lastIndexOf('/')
  return idx < 0 ? [norm, ''] : [norm.slice(idx + 1), norm.slice(0, idx)]
}

interface Props {
  project: Project
  repoStatus?: StatusMap[string]
  prefs?: Prefs
}

export function ContextDrawer({ project, repoStatus, prefs }: Props) {
  const qc = useQueryClient()
  const contextTab = useUi((s) => s.contextTab)
  const setContextTab = useUi((s) => s.setContextTab)
  const [width, setWidth] = useState(loadWidth)
  const widthRef = useRef(width)
  widthRef.current = width

  const changes = useGitChanges(project.id)
  const stashes = useGitStashes(project.id, contextTab === 'changes')
  const changeCount = changes.data ? changes.data.length : (repoStatus?.ok ? repoStatus.data.changes : 0)

  if (!contextTab) return null

  const refreshGit = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: qk.gitChanges(project.id) }),
      qc.invalidateQueries({ queryKey: qk.gitStashes(project.id) }),
      qc.invalidateQueries({ queryKey: ['gitDiff', project.id] }),
      qc.invalidateQueries({ queryKey: ['gitHistory', project.id] }),
      qc.invalidateQueries({ queryKey: ['gitHistoryRefs', project.id] }),
      qc.invalidateQueries({ queryKey: qk.worktrees(project.id) }),
      qc.invalidateQueries({ queryKey: qk.branches(project.id) }),
      refreshStatus(qc, project.id)
    ])
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startW = widthRef.current
    const onMove = (ev: PointerEvent) => {
      const next = clampWidth(startW + (startX - ev.clientX))
      widthRef.current = next
      setWidth(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try {
        localStorage.setItem(WIDTH_STORAGE_KEY, String(widthRef.current))
      } catch {
        // ignore
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <aside className="context-drawer" style={{ width: `${width}px` }} aria-label="项目检查器">
      <div className="context-resizer" title="左右拖动调整宽度" onPointerDown={startResize} />
      <div className="context-header">
        <div className="context-tabs" role="tablist" aria-label="检查器视图">
          <button
            type="button"
            role="tab"
            aria-selected={contextTab === 'overview'}
            className={`context-tab${contextTab === 'overview' ? ' active' : ''}`}
            title="项目概览：常用入口 / 脚本 / 发版"
            onClick={() => setContextTab('overview')}
          >
            <span>概览</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={contextTab === 'files'}
            className={`context-tab${contextTab === 'files' ? ' active' : ''}`}
            title="文件树（Ctrl+Shift+E）"
            onClick={() => setContextTab('files')}
          >
            <IconFolder size={13} />
            <span>文件</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={contextTab === 'changes'}
            className={`context-tab${contextTab === 'changes' ? ' active' : ''}`}
            title="Git 与 Graph（Ctrl+Shift+G）"
            onClick={() => setContextTab('changes')}
          >
            <IconBranch size={13} />
            <span>Git</span>
            {changeCount > 0 && <span className="context-badge tnum">{changeCount}</span>}
          </button>
        </div>
        <button
          type="button"
          className="icon-btn context-close"
          title="收起右侧栏（Ctrl+\）"
          aria-label="收起右侧栏"
          onClick={() => setContextTab(null)}
        >
          ×
        </button>
      </div>
      <div className="context-body">
        {contextTab === 'overview' ? (
          <ProjectOverviewPanel project={project} repoStatus={repoStatus} prefs={prefs} />
        ) : contextTab === 'files' ? (
          <DrawerFileTree projectId={project.id} changes={changes.data} />
        ) : (
          <OrcaGitPanel
            project={project}
            repoStatus={repoStatus}
            changes={changes}
            stashes={stashes}
            onRefresh={refreshGit}
          />
        )}
      </div>
    </aside>
  )
}

function OrcaGitPanel({
  project,
  repoStatus,
  changes,
  stashes,
  onRefresh
}: {
  project: Project
  repoStatus?: StatusMap[string]
  changes: ReturnType<typeof useGitChanges>
  stashes: ReturnType<typeof useGitStashes>
  onRefresh(): Promise<void>
}) {
  const qc = useQueryClient()
  const action = useGitAction()
  const openInspector = useUi((s) => s.openInspector)
  const openAllChanges = useUi((s) => s.openAllChanges)

  const [moreOpen, setMoreOpen] = useState(false)
  const [newBranch, setNewBranch] = useState<string | null>(null)
  const [baseBranch, setBaseBranch] = useState('')
  const [merging, setMerging] = useState(false)
  const [mergeFrom, setMergeFrom] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const [stashNote, setStashNote] = useState<string | null>(null)

  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [commitMsg, setCommitMsg] = useState('')
  const [writer, setWriter] = useState<ReportWriter>(loadCommitWriter)
  const [busy, setBusy] = useState(false)
  const [generatingMsg, setGeneratingMsg] = useState(false)

  const [changesOpen, setChangesOpen] = useState(true)
  const [stashOpen, setStashOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [graphScope, setGraphScope] = useState<'all' | 'head'>('all')
  const [authorDraft, setAuthorDraft] = useState('')
  const [authorFilter, setAuthorFilter] = useState('')
  const [openCommit, setOpenCommit] = useState<string | null>(null)

  const moreRef = useRef<HTMLDivElement>(null)
  const files = changes.data ?? []
  const stashList = stashes.data ?? []
  const creating = newBranch !== null
  const branches = useBranches(project.id, creating || merging)

  useEffect(() => {
    if (!moreOpen) return
    const onDown = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [moreOpen])

  useEffect(() => {
    const next = authorDraft.trim()
    const timer = setTimeout(() => setAuthorFilter((prev) => (prev === next ? prev : next)), 300)
    return () => clearTimeout(timer)
  }, [authorDraft])

  useEffect(() => {
    if (!changes.data) return
    setSelected((prev) => {
      if (prev === null) return new Set(changes.data.map((c) => c.path))
      const valid = new Set(changes.data.map((c) => c.path))
      return new Set([...prev].filter((p) => valid.has(p)))
    })
  }, [changes.data])

  const chosen = files.filter((f) => selected?.has(f.path)).map((f) => f.path)
  const allSelected = files.length > 0 && chosen.length === files.length

  const toggleFile = (path: string) => {
    const next = new Set(selected ?? [])
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setSelected(next)
  }

  const toggleAll = () => {
    if (allSelected) setSelected(new Set())
    else setSelected(new Set(files.map((f) => f.path)))
  }

  const generateAiCommitMsg = async () => {
    if (generatingMsg) {
      void api.git.cancelGenerateCommitMsg()
      return
    }
    if (busy || chosen.length === 0) return
    setGeneratingMsg(true)
    try {
      const suggestion = await unwrap(api.git.generateCommitMsg(project.id, chosen, writer))
      if (suggestion.source === 'ai') {
        setCommitMsg(suggestion.message)
        toast.success('已生成提交信息，确认后可提交')
      } else {
        setCommitMsg((current) => (current.trim() ? current : suggestion.message))
        toast.failure(`${suggestion.reason}；已填入本地草稿`)
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REPORT_CANCELLED') {
        toast.success('已取消 AI 生成')
      } else {
        toast.error(err, 'AI 生成提交信息失败')
      }
    } finally {
      setGeneratingMsg(false)
    }
  }

  const submitCommit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || generatingMsg || chosen.length === 0 || !commitMsg.trim()) return
    setBusy(true)
    try {
      const hash = await unwrap(api.git.commit(project.id, chosen, commitMsg.trim()))
      toast.success(`已提交 ${hash}（${chosen.length} 个文件）`)
      setCommitMsg('')
      setSelected(null)
      await onRefresh()
    } catch (err) {
      toast.error(err, '提交失败')
    } finally {
      setBusy(false)
    }
  }

  const doDiscard = async (targets: string[], label: string) => {
    if (busy || generatingMsg || targets.length === 0) return
    if (!window.confirm(`确认撤销${label}的本地改动？\n\n已跟踪文件将恢复到 HEAD，未跟踪的新文件将被删除，此操作不可恢复。`)) return
    setBusy(true)
    try {
      await unwrap(api.git.discard(project.id, targets))
      toast.success(`已撤销 ${targets.length} 个文件的改动`)
      await onRefresh()
    } catch (err) {
      toast.error(err, '撤销改动失败')
    } finally {
      setBusy(false)
    }
  }

  const doStashPush = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || files.length === 0) return
    setBusy(true)
    try {
      await unwrap(api.git.stashPush(project.id, stashNote?.trim() || undefined))
      toast.success('已贮藏当前工作区改动')
      setStashNote(null)
      setSelected(null)
      setStashOpen(true)
      await onRefresh()
    } catch (err) {
      toast.error(err, '贮藏失败')
    } finally {
      setBusy(false)
    }
  }

  const doStashPop = async (index: number, ref: string) => {
    if (busy) return
    setBusy(true)
    try {
      await unwrap(api.git.stashPop(project.id, index))
      toast.success(`已弹出 ${ref}`)
      setSelected(null)
      await onRefresh()
    } catch (err) {
      toast.error(err, `弹出 ${ref} 失败`)
      await onRefresh()
    } finally {
      setBusy(false)
    }
  }

  const doStashDrop = async (index: number, ref: string, msg: string) => {
    if (busy) return
    if (!window.confirm(`确认丢弃贮藏 ${ref}？\n\n${msg}\n丢弃后无法恢复。`)) return
    setBusy(true)
    try {
      await unwrap(api.git.stashDrop(project.id, index))
      toast.success(`已丢弃 ${ref}`)
      await qc.invalidateQueries({ queryKey: qk.gitStashes(project.id) })
    } catch (err) {
      toast.error(err, '丢弃贮藏失败')
    } finally {
      setBusy(false)
    }
  }

  const currentBranch = repoStatus?.ok ? (repoStatus.data.branch ?? 'HEAD') : 'HEAD'
  const history = useInfiniteQuery({
    queryKey: ['gitHistory', project.id, graphScope === 'all' ? '__ALL__' : currentBranch, authorFilter],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.git.history(project.id, {
          ref: currentBranch,
          all: graphScope === 'all',
          author: authorFilter || undefined,
          skip: pageParam,
          limit: 40
        })
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.hasMore ? pages.reduce((count, page) => count + page.commits.length, 0) : undefined,
    enabled: historyOpen,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false
  })

  const commitFiles = useQuery({
    queryKey: ['gitCommitFiles', project.id, openCommit ?? ''],
    queryFn: () => unwrap(api.git.commitFiles(project.id, openCommit as string)),
    enabled: historyOpen && Boolean(openCommit),
    retry: false
  })

  const commits = history.data?.pages.flatMap((page) => page.commits) ?? []
  const graphRows = useMemo(() => buildGitGraphRows(commits), [commits])

  const submitBranch = (e: FormEvent) => {
    e.preventDefault()
    if (!newBranch?.trim() || !baseBranch.trim()) return
    action.mutate({ kind: 'createBranch', id: project.id, branch: newBranch.trim(), startPoint: baseBranch.trim() })
    setNewBranch(null)
    setBaseBranch('')
  }

  const submitMerge = (e: FormEvent) => {
    e.preventDefault()
    const source = mergeFrom.trim()
    const target = mergeInto.trim()
    if (!source || !target || source === target) return
    if (!window.confirm(`确认把 ${source} 合并到 ${target}？\n\n项目：${project.name}\n会先切到 ${target}。`)) return
    action.mutate({ kind: 'merge', id: project.id, source, target })
    setMerging(false)
    setMergeFrom('')
    setMergeInto('')
  }

  return (
    <div className="orca-git-panel">
      {/* 1. 顶部极简同步条 */}
      <div className="orca-git-head" ref={moreRef}>
        <div className="orca-git-branch-wrap">
          {repoStatus?.ok ? (
            <>
              <BranchSwitcher projectId={project.id} projectName={project.name} branch={repoStatus.data.branch} />
              {repoStatus.data.upstream && (
                <span className="mono hint orca-sync-chip" title={repoStatus.data.upstream}>
                  ↑{repoStatus.data.ahead}
                  <span className={repoStatus.data.behind ? ' error-text' : ''}> ↓{repoStatus.data.behind}</span>
                </span>
              )}
            </>
          ) : (
            <span className="muted hint">读取分支…</span>
          )}
        </div>
        <div className="orca-git-icons">
          <button
            type="button"
            className="icon-btn"
            title="刷新 Git 状态"
            disabled={changes.isFetching || stashes.isFetching}
            onClick={() => void onRefresh()}
          >
            <IconRefresh size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Pull（仅快进合并）"
            disabled={action.isPending}
            onClick={() => {
              const branch = repoStatus?.ok ? (repoStatus.data.branch ?? '(detached)') : '当前分支'
              if (window.confirm(`确认 pull？\n\n项目：${project.name}\n分支：${branch}（仅快进合并）`)) {
                action.mutate({ kind: 'pull', id: project.id })
              }
            }}
          >
            ↓
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Push"
            disabled={action.isPending}
            onClick={() => {
              const branch = repoStatus?.ok ? (repoStatus.data.branch ?? '(detached)') : '当前分支'
              const ahead = repoStatus?.ok ? repoStatus.data.ahead : 0
              if (window.confirm(`确认 push？\n\n项目：${project.name}\n分支：${branch}\n领先 ${ahead} 个提交`)) {
                action.mutate({ kind: 'push', id: project.id })
              }
            }}
          >
            ↑
          </button>
          <button
            type="button"
            className={`icon-btn${moreOpen ? ' active' : ''}`}
            title="更多 Git 操作"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
          >
            ⋯
          </button>
        </div>
        {moreOpen && (
          <div className="orca-git-more-menu">
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); action.mutate({ kind: 'fetch', id: project.id }) }}>
              Fetch
            </button>
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); setMerging(false); setBaseBranch(''); setNewBranch('') }}>
              新建分支
            </button>
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); setNewBranch(null); setMergeFrom(''); setMergeInto(repoStatus?.ok && repoStatus.data.branch ? repoStatus.data.branch : ''); setMerging(true) }}>
              合并分支
            </button>
            <button type="button" className="orca-menu-item" disabled={files.length === 0} onClick={() => { setMoreOpen(false); setStashNote('') }}>
              贮藏全部
            </button>
            <button type="button" className="orca-menu-item danger" disabled={chosen.length === 0} onClick={() => { setMoreOpen(false); void doDiscard(chosen, `选中的 ${chosen.length} 个文件`) }}>
              撤销选中（{chosen.length}）
            </button>
            <button type="button" className="orca-menu-item" onClick={() => { setMoreOpen(false); void openRemote(project.id) }}>
              打开远程仓库 ↗
            </button>
          </div>
        )}
      </div>

      {/* 可选分支/合并/贮藏内联表单 */}
      {creating && (
        <form className="context-branch-form" onSubmit={submitBranch}>
          <select className="mono" value={baseBranch} onChange={(e) => setBaseBranch(e.target.value)}>
            <option value="" disabled>{branches.isLoading ? '加载分支…' : '选择基分支'}</option>
            <BranchChoices branches={branches.data} remote />
          </select>
          <input autoFocus className="mono" placeholder="feature/xxx" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} />
          <div className="button-row">
            <button className="btn btn-small btn-primary" type="submit" disabled={!baseBranch.trim() || !newBranch.trim()}>创建并切换</button>
            <button className="btn btn-small btn-ghost" type="button" onClick={() => { setNewBranch(null); setBaseBranch('') }}>取消</button>
          </div>
        </form>
      )}
      {merging && (
        <form className="context-branch-form" onSubmit={submitMerge}>
          <select className="mono" value={mergeFrom} onChange={(e) => setMergeFrom(e.target.value)}>
            <option value="" disabled>{branches.isLoading ? '加载分支…' : '源分支'}</option>
            <BranchChoices branches={branches.data} remote />
          </select>
          <select className="mono" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
            <option value="" disabled>{branches.isLoading ? '加载分支…' : '目标分支'}</option>
            <BranchChoices branches={branches.data} remote={false} />
          </select>
          <div className="button-row">
            <button className="btn btn-small btn-primary" type="submit" disabled={!mergeFrom.trim() || !mergeInto.trim() || mergeFrom === mergeInto}>合并</button>
            <button className="btn btn-small btn-ghost" type="button" onClick={() => { setMerging(false); setMergeFrom(''); setMergeInto('') }}>取消</button>
          </div>
        </form>
      )}
      {stashNote !== null && (
        <form className="context-branch-form" onSubmit={(e) => void doStashPush(e)}>
          <input autoFocus value={stashNote} placeholder="可选贮藏备注（留空用 WIP）" onChange={(e) => setStashNote(e.target.value)} />
          <div className="button-row">
            <button className="btn btn-small btn-primary" type="submit" disabled={busy}>确认贮藏</button>
            <button className="btn btn-small btn-ghost" type="button" onClick={() => setStashNote(null)}>取消</button>
          </div>
        </form>
      )}

      {/* 2. 吸顶紧凑提交框 */}
      <form className="orca-commit-box" onSubmit={(e) => void submitCommit(e)}>
        <textarea
          className="orca-commit-input"
          rows={2}
          value={commitMsg}
          disabled={busy || generatingMsg || files.length === 0}
          placeholder={files.length === 0 ? '工作区干净，暂无改动' : '提交信息（Ctrl+Enter 提交，不 push）'}
          onChange={(e) => setCommitMsg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void submitCommit()
            }
          }}
        />
        <div className="orca-commit-bar">
          <button
            type="button"
            className="btn btn-small btn-ghost orca-ai-btn"
            disabled={busy || (!generatingMsg && chosen.length === 0)}
            title={generatingMsg ? '取消 AI 生成' : '根据勾选文件 diff 生成提交信息'}
            onClick={() => void generateAiCommitMsg()}
          >
            <IconSparkles size={12} />
            <span>{generatingMsg ? '取消' : 'AI'}</span>
          </button>
          <select
            className="orca-writer-sel"
            value={writer}
            disabled={busy || generatingMsg}
            onChange={(e) => {
              const next = e.target.value as ReportWriter
              setWriter(next)
              saveCommitWriter(next)
            }}
          >
            {WRITER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button
            type="submit"
            className="btn btn-small btn-primary orca-commit-submit"
            disabled={busy || generatingMsg || chosen.length === 0 || !commitMsg.trim()}
          >
            {busy ? '提交中…' : `提交 (${chosen.length})`}
          </button>
        </div>
      </form>

      {/* 3. All Changes 合并 Diff 入口 */}
      {files.length > 0 && (
        <button type="button" className="orca-all-changes-btn" onClick={() => openAllChanges(project.id)}>
          <span>All Changes</span>
          <span className="hint tnum">{files.length} 个文件 ↗</span>
        </button>
      )}

      {/* 4. 三个可折叠分区：改动 / 已贮藏 / 历史 · Git Graph */}
      <div className="orca-git-scroll">
        <div className="orca-git-sec">
          <div className="orca-git-sec-head" onClick={() => setChangesOpen((v) => !v)}>
            <span>{changesOpen ? '▾' : '▸'}</span>
            <span>改动</span>
            <span className="context-badge tnum">{files.length}</span>
            {files.length > 0 && (
              <span className="orca-sec-acts" onClick={(e) => e.stopPropagation()}>
                <button type="button" onClick={toggleAll}>{allSelected ? '取消' : '全选'}</button>
                <button type="button" title="撤销全部选中" onClick={() => void doDiscard(chosen, `选中的 ${chosen.length} 个文件`)}>↶</button>
              </span>
            )}
          </div>
          {changesOpen && (
            <div>
              {changes.isPending && <p className="hint file-tree-note">读取本地改动…</p>}
              {changes.isError && <p className="error-text file-tree-note">{changes.error.message}</p>}
              {changes.data && files.length === 0 && <p className="hint file-tree-note">工作区干净。</p>}
              {files.map((f) => {
                const [name, dir] = splitFilePath(f.path)
                const badge = f.code.trim().slice(-1) || 'M'
                return (
                  <div
                    key={f.path}
                    className="orca-file-row"
                    onClick={() => openInspector('diff', project.id, f.path)}
                  >
                    <input
                      type="checkbox"
                      checked={selected?.has(f.path) ?? false}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleFile(f.path)}
                    />
                    <span className="orca-file-name ellipsis" title={f.path}>{name}</span>
                    <span className="orca-file-dir ellipsis">{dir}</span>
                    <span className={`file-git-badge badge-${badge === '?' ? 'u' : badge.toLowerCase()} orca-badge-rest`}>{badge}</span>
                    <span className="orca-row-hover" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="orca-mini-btn" title="打开原文" onClick={() => openInspector('file', project.id, f.path)}>文</button>
                      <button type="button" className="orca-mini-btn danger" title="撤销改动" onClick={() => void doDiscard([f.path], `「${f.path}」`)}>↶</button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="orca-git-sec">
          <div className="orca-git-sec-head" onClick={() => setStashOpen((v) => !v)}>
            <span>{stashOpen ? '▾' : '▸'}</span>
            <span>已贮藏</span>
            <span className="context-badge tnum">{stashList.length}</span>
          </div>
          {stashOpen && (
            <div>
              {stashList.length === 0 && <p className="hint file-tree-note">暂无贮藏。</p>}
              {stashList.map((s) => (
                <div key={s.ref} className="orca-stash-row">
                  <span className="mono muted">{s.ref.replace('stash@', '')}</span>
                  <span className="ellipsis" title={s.message}>{s.message}</span>
                  <span className="muted orca-stash-age">{s.age}</span>
                  <span className="orca-row-hover">
                    <button type="button" className="orca-mini-btn" title="弹出恢复" onClick={() => void doStashPop(s.index, s.ref)}>↩</button>
                    <button type="button" className="orca-mini-btn danger" title="丢弃" onClick={() => void doStashDrop(s.index, s.ref, s.message)}>×</button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="orca-git-sec">
          <div className="orca-git-sec-head" onClick={() => setHistoryOpen((v) => !v)}>
            <span>{historyOpen ? '▾' : '▸'}</span>
            <span>历史 · Git Graph</span>
            {commits.length > 0 && <span className="context-badge tnum">{commits.length}</span>}
          </div>
          {historyOpen && (
            <div>
              <div className="orca-graph-tools">
                <button type="button" className={`orca-chip${graphScope === 'all' ? ' on' : ''}`} onClick={() => { setGraphScope('all'); setOpenCommit(null) }}>全部分支</button>
                <button type="button" className={`orca-chip${graphScope === 'head' ? ' on' : ''}`} onClick={() => { setGraphScope('head'); setOpenCommit(null) }}>当前分支</button>
                <input
                  className="orca-graph-author"
                  placeholder="作者"
                  value={authorDraft}
                  onChange={(e) => setAuthorDraft(e.target.value)}
                />
              </div>
              {history.isPending && <p className="hint file-tree-note">读取提交图…</p>}
              {history.isError && <p className="error-text file-tree-note">{history.error.message}</p>}
              {commits.map((commit, idx) => {
                const row = graphRows[idx]
                const laneCount = Math.max(1, Math.min(5, row?.maxLanes ?? 1))
                const svgW = laneCount * 12 + 6
                const xOf = (lane: number) => 8 + Math.min(4, lane) * 12
                const dotColor = GRAPH_COLORS[(row?.colorIndex ?? 0) % GRAPH_COLORS.length]
                const expanded = openCommit === commit.hash
                return (
                  <div key={commit.hash}>
                    <div
                      className={`orca-graph-row${expanded ? ' selected' : ''}`}
                      onClick={() => setOpenCommit(expanded ? null : commit.hash)}
                    >
                      <svg className="orca-graph-svg" width={svgW} height={38} viewBox={`0 0 ${svgW} 38`} aria-hidden="true">
                        {(row?.edges ?? []).map((edge, ei) => {
                          const x1 = xOf(edge.fromLane)
                          const x2 = xOf(edge.toLane)
                          const stroke = GRAPH_COLORS[edge.colorIndex % GRAPH_COLORS.length]
                          if (edge.kind === 'pass') {
                            return <line key={ei} x1={x1} y1={0} x2={x2} y2={38} stroke={stroke} strokeWidth={1.6} opacity={0.8} />
                          }
                          if (edge.kind === 'top') {
                            return <line key={ei} x1={x1} y1={0} x2={x2} y2={19} stroke={stroke} strokeWidth={1.6} opacity={0.85} />
                          }
                          if (edge.kind === 'merge') {
                            return <path key={ei} d={`M ${x1} 0 C ${x1} 12, ${x2} 10, ${x2} 19`} fill="none" stroke={stroke} strokeWidth={1.6} opacity={0.85} />
                          }
                          if (x1 === x2) {
                            return <line key={ei} x1={x1} y1={19} x2={x2} y2={38} stroke={stroke} strokeWidth={1.6} opacity={0.85} />
                          }
                          return <path key={ei} d={`M ${x1} 19 C ${x1} 28, ${x2} 28, ${x2} 38`} fill="none" stroke={stroke} strokeWidth={1.6} opacity={0.85} />
                        })}
                        <circle
                          cx={xOf(row?.lane ?? 0)}
                          cy={19}
                          r={row?.refs.some((r) => r.kind === 'head') ? 4 : 3.2}
                          fill={dotColor}
                          stroke="var(--bg-rail)"
                          strokeWidth={1.4}
                        />
                      </svg>
                      <div className="orca-graph-meta">
                        <div className="orca-graph-subj ellipsis" title={commit.subject}>{commit.subject || '(无标题)'}</div>
                        <div className="orca-graph-sub">
                          <span className="mono">{commit.short}</span>
                          {row?.refs.slice(0, 2).map((ref) => (
                            <span key={`${ref.kind}:${ref.label}`} className={`orca-ref-pill ${ref.kind}`}>{ref.label}</span>
                          ))}
                          <span className="orca-graph-time">{relativeTime(Date.parse(commit.time) || 0)}</span>
                        </div>
                      </div>
                    </div>
                    {expanded && (
                      <CommitFilesList
                        files={commitFiles.data}
                        pending={commitFiles.isPending}
                        error={commitFiles.isError ? commitFiles.error.message : null}
                        onOpen={(path) => openInspector('diff', project.id, path, commit.hash)}
                      />
                    )}
                  </div>
                )
              })}
              {history.hasNextPage && (
                <button
                  type="button"
                  className="btn btn-small btn-ghost orca-load-more"
                  disabled={history.isFetchingNextPage}
                  onClick={() => void history.fetchNextPage()}
                >
                  {history.isFetchingNextPage ? '加载中…' : '加载更多提交'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CommitFilesList({
  files,
  pending,
  error,
  onOpen
}: {
  files?: CommitFileChange[]
  pending: boolean
  error: string | null
  onOpen(path: string): void
}) {
  if (pending) return <p className="hint file-tree-note">读取文件…</p>
  if (error) return <p className="error-text file-tree-note">{error}</p>
  if (!files?.length) return <p className="hint file-tree-note">无变更文件。</p>
  return (
    <div className="orca-commit-files">
      {files.map((item) => (
        <button
          key={`${item.status}:${item.oldPath ?? ''}:${item.path}`}
          type="button"
          className="orca-commit-file"
          onClick={() => onOpen(item.path)}
        >
          <span className={`file-git-badge badge-${item.status.toLowerCase()}`}>{item.status}</span>
          <span className="mono ellipsis">{item.oldPath ? `${item.oldPath} → ${item.path}` : item.path}</span>
        </button>
      ))}
    </div>
  )
}

function BranchChoices({ branches, remote }: { branches?: BranchList; remote: boolean }) {
  return (
    <>
      <optgroup label="本地">
        {(branches?.local ?? []).map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </optgroup>
      {remote && (branches?.remote.length ?? 0) > 0 && (
        <optgroup label="远程">
          {branches?.remote.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </optgroup>
      )}
    </>
  )
}

function DrawerFileTree({ projectId, changes }: { projectId: string; changes?: WorktreeChange[] }) {
  const openInspector = useUi((s) => s.openInspector)
  const [showIgnored, setShowIgnored] = useState(false)
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [children, setChildren] = useState<Record<string, ProjectFileEntry[]>>({})
  const [truncatedDirs, setTruncatedDirs] = useState<Set<string>>(() => new Set())
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set())
  const [dirVersion, setDirVersion] = useState(0)

  const rootQuery = useQuery({
    queryKey: ['projectFiles', projectId, '', showIgnored, dirVersion],
    queryFn: () => unwrap(api.files.list(projectId, '', showIgnored)),
    retry: false
  })

  useEffect(() => {
    setExpanded(new Set())
    setChildren({})
    setTruncatedDirs(new Set())
    setLoadingDirs(new Set())
  }, [projectId, showIgnored, dirVersion])

  const changeInfo = useMemo(() => {
    const map = new Map<string, string>()
    const dirDirty = new Set<string>()
    for (const c of changes ?? []) {
      const normalized = c.path.replace(/\\/g, '/')
      map.set(normalized, c.code)
      const parts = normalized.split('/')
      for (let i = 1; i < parts.length; i++) dirDirty.add(parts.slice(0, i).join('/'))
    }
    return { map, dirDirty }
  }, [changes])

  const toggleDir = async (dirPath: string) => {
    if (expanded.has(dirPath)) {
      setExpanded((prev) => {
        const next = new Set(prev)
        next.delete(dirPath)
        return next
      })
      return
    }
    setExpanded((prev) => new Set(prev).add(dirPath))
    if (children[dirPath]) return
    setLoadingDirs((prev) => new Set(prev).add(dirPath))
    try {
      const res = await unwrap(api.files.list(projectId, dirPath, showIgnored))
      setChildren((prev) => ({ ...prev, [dirPath]: res.entries }))
      if (res.truncated) setTruncatedDirs((prev) => new Set(prev).add(dirPath))
    } catch (error) {
      toast.error(error, `读取目录失败：${dirPath}`)
      setExpanded((prev) => {
        const next = new Set(prev)
        next.delete(dirPath)
        return next
      })
    } finally {
      setLoadingDirs((prev) => {
        const next = new Set(prev)
        next.delete(dirPath)
        return next
      })
    }
  }

  const normalizedFilter = filter.trim().toLowerCase()
  const matchesFilter = (entry: ProjectFileEntry): boolean => {
    if (!normalizedFilter) return true
    if (entry.name.toLowerCase().includes(normalizedFilter) || entry.path.toLowerCase().includes(normalizedFilter)) return true
    if (entry.kind === 'dir' && children[entry.path]) return children[entry.path].some(matchesFilter)
    return false
  }

  const renderNodes = (entries: ProjectFileEntry[], depth: number): ReactNode =>
    entries.filter(matchesFilter).map((entry) => {
      const isDir = entry.kind === 'dir'
      const isOpen = expanded.has(entry.path)
      const isLoading = loadingDirs.has(entry.path)
      const status = !isDir ? changeInfo.map.get(entry.path) : undefined
      const badge = statusBadge(status)
      const hasDirtyChild = isDir && changeInfo.dirDirty.has(entry.path)
      return (
        <div key={entry.path}>
          <button
            type="button"
            className={`file-tree-row${entry.ignored ? ' ignored' : ''}`}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            title={`${entry.path}（可拖入终端）`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', quoteForTerminal(entry.path))
              e.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => {
              if (isDir) void toggleDir(entry.path)
              else openInspector('file', projectId, entry.path)
            }}
          >
            <span className="file-tree-arrow muted">{isDir ? (isOpen ? '▾' : '▸') : ''}</span>
            <span className="file-tree-name ellipsis">{entry.name}</span>
            {badge && <span className={`file-git-badge badge-${badge === '?' ? 'u' : badge.toLowerCase()}`}>{badge}</span>}
            {hasDirtyChild && !badge && <span className="file-git-dot" aria-label="包含改动" />}
          </button>
          {isDir && isOpen && (
            <div>
              {isLoading && <div className="file-tree-note hint" style={{ paddingLeft: `${24 + depth * 12}px` }}>加载中…</div>}
              {children[entry.path] && renderNodes(children[entry.path], depth + 1)}
              {truncatedDirs.has(entry.path) && <div className="file-tree-note hint" style={{ paddingLeft: `${24 + depth * 12}px` }}>条目过多，已截断</div>}
            </div>
          )}
        </div>
      )
    })

  return (
    <div className="context-section">
      <div className="context-toolbar">
        <input type="search" aria-label="筛选文件" placeholder="筛选已展开的文件…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" className="icon-btn" title="刷新文件树" onClick={() => setDirVersion((v) => v + 1)}>
          <IconRefresh size={13} />
        </button>
      </div>
      <label className="checkbox context-ignored-toggle">
        <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} />
        显示忽略目录
      </label>
      <div className="context-list file-tree" role="tree" aria-label="项目文件">
        {rootQuery.isPending && <p className="hint file-tree-note">读取目录…</p>}
        {rootQuery.isError && <p className="error-text file-tree-note">{rootQuery.error.message}</p>}
        {rootQuery.data && renderNodes(rootQuery.data.entries, 0)}
      </div>
      <div className="context-foot hint">点击在聚焦分屏打开 · 可拖入终端</div>
    </div>
  )
}