import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import type { Project, ReportWriter, TerminalTargetSelection } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, useTerminalBinding } from '../queries'
import { useShells } from '../stores/shells'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { ensureTerminal, focusTerminal } from '../terminals'
import { WRITER_OPTIONS } from './ReportsPage'
import { newWorktreeSelection, TerminalTargetFields, type TerminalTargetDraft } from './TerminalTargetFields'

const TERMINAL_AI_KEY = 'wb.terminalAiWriter'

function loadTerminalWriter(): ReportWriter {
  try {
    const saved = localStorage.getItem(TERMINAL_AI_KEY)
    return saved === 'codex' || saved === 'cursor' ? saved : 'claude'
  } catch {
    return 'claude'
  }
}

interface Props {
  tapdKey?: string
  initialTitle: string
  initialDescription?: string
  defaultProjectId?: string
  projects: Project[]
  onClose(): void
  onDispatched?(): void
}

export function TerminalDispatchDialog({
  tapdKey,
  initialTitle,
  initialDescription,
  defaultProjectId,
  projects,
  onClose,
  onDispatched
}: Props) {
  const qc = useQueryClient()
  const headingId = useId()
  const availableProjects = projects.filter((p) => p.available)
  const [writer, setWriter] = useState<ReportWriter>(loadTerminalWriter)
  const [draft, setDraft] = useState<TerminalTargetDraft>({})
  const { saveDefault, rebind } = draft
  const [title, setTitle] = useState(initialTitle)
  const [description, setDescription] = useState(initialDescription ?? '')
  const [ensureCard, setEnsureCard] = useState(true)
  const [skipDesigns, setSkipDesigns] = useState<string[]>([])
  const [skipApis, setSkipApis] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const submitting = useRef(false)

  const bindingQuery = useTerminalBinding(tapdKey)
  const binding = bindingQuery.data
  const continuing = Boolean(binding && !rebind)
  const firstProject = availableProjects.find((p) => p.id === (binding?.projectId ?? defaultProjectId))?.id ??
    availableProjects.find((p) => p.id === defaultProjectId)?.id ?? availableProjects[0]?.id ?? ''
  const projectId = continuing && binding ? binding.projectId : draft.projectId ?? firstProject
  const bindingReady = !tapdKey || bindingQuery.isSuccess
  const projectAvailable = availableProjects.some((p) => p.id === projectId)
  const targets = useQuery({
    queryKey: qk.terminalTargets(projectId, tapdKey),
    queryFn: () => unwrap(api.tapd.terminalTargets(projectId, tapdKey)),
    enabled: bindingReady && !continuing && projectAvailable,
    retry: false
  })
  const mode = draft.mode ?? targets.data?.defaultMode ?? 'in_place'
  const preview = mode === 'in_place' ? targets.data?.inPlace :
    mode === 'worktree' ? targets.data?.worktrees.find((tree) => tree.cwd === draft.pickedPath) : null
  const creation = targets.data?.creation
  const branch = draft.branch ?? creation?.branch ?? ''
  const suggestedBase = creation?.suggestedBase ?? ''
  const baseRef = draft.baseRef ?? (creation?.baseRefs.includes(suggestedBase) ? suggestedBase : '')
  let selection: TerminalTargetSelection | null = null
  if (continuing) selection = { mode: 'bound' }
  else if (mode === 'create') {
    const created = newWorktreeSelection(creation, branch, baseRef, draft.checkoutExisting)
    if (created) selection = { ...created, rebind }
  } else if (preview) {
    selection = { mode, cwd: preview.cwd, branch: preview.branch, detachedHead: preview.detachedHead, rebind, saveDefault }
  }

  const align = useQuery({
    queryKey: qk.align(tapdKey ?? ''),
    queryFn: () => unwrap(api.align.list(tapdKey as string)),
    enabled: Boolean(tapdKey)
  })
  const designs = align.data?.designs ?? []
  const apis = align.data?.apis ?? []
  const designCount = designs.filter((d) => !skipDesigns.includes(d.url)).length
  const apiCount = apis.filter((a) => !skipApis.includes(a.target)).length

  const toggle = (id: string, include: boolean, skipped: string[], setSkipped: (next: string[]) => void) => {
    setSkipped(include ? skipped.filter((x) => x !== id) : [...skipped, id])
  }

  const submit = async () => {
    if (!projectAvailable || !title.trim() || !selection || !bindingReady || submitting.current) return
    submitting.current = true
    setBusy(true)
    setSubmitError(undefined)
    try {
      const res = await unwrap(
        api.tapd.dispatchTerminal({
          tapdKey,
          projectId,
          target: selection,
          writer,
          title: title.trim(),
          description,
          ensureCard: tapdKey ? ensureCard : false,
          align: tapdKey ? { skipDesigns, skipApis } : undefined
        })
      )
      const { session } = res
      ensureTerminal(session.id, true)
      useShells.getState().upsert(session)
      useUi.getState().setLogTab({ kind: 'shell', id: session.id })
      useUi.getState().setLogOpen(true)
      setTimeout(() => focusTerminal(session.id), 50)

      if (tapdKey) {
        void qc.invalidateQueries({ queryKey: qk.terminalBinding(tapdKey) })
        if (res.card) void qc.invalidateQueries({ queryKey: qk.tapdDetail(tapdKey) })
      }
      if (saveDefault) void qc.invalidateQueries({ queryKey: qk.prefs })
      toast.success(res.reused ? '已打开此任务的终端' : '已向终端发送 AI 启动命令', title.trim())
      if (res.warning) toast.failure(res.warning)
      onDispatched?.()
      onClose()
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : String(e))
      if (tapdKey) {
        const latest = (await bindingQuery.refetch()).data
        if (selection.mode !== 'bound' && latest?.projectId === projectId && latest.cwd === selection.cwd &&
          latest.branch === selection.branch && (selection.mode === 'create' || latest.detachedHead === selection.detachedHead)) {
          setDraft((current) => ({ ...current, rebind: false }))
        }
      }
      if (!continuing) void targets.refetch()
      if (saveDefault) void qc.invalidateQueries({ queryKey: qk.prefs })
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal form" role="dialog" aria-modal="true" aria-labelledby={headingId} onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <h2 id={headingId}>{continuing ? '继续终端任务' : '派给终端 AI 处理'}</h2>
        <label>
          <span>终端 AI 工具</span>
          <select
            value={writer}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value as ReportWriter
              setWriter(next)
              try {
                localStorage.setItem(TERMINAL_AI_KEY, next)
              } catch {
                // ignore
              }
            }}
          >
            {WRITER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <TerminalTargetFields
          busy={busy} projects={availableProjects} projectId={projectId} draft={draft} mode={mode}
          preview={preview} branch={branch} baseRef={baseRef} bindingQuery={bindingQuery} targets={targets}
          bindingRequired={Boolean(tapdKey)}
          onChange={(next) => { setDraft(next); setSubmitError(undefined) }}
        />
        <label>
          <span>任务标题</span>
          <input value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>描述与实现要求</span>
          <textarea
            rows={5}
            value={description}
            disabled={busy}
            placeholder="补充任务背景、复现步骤、涉及页面或具体实现要求…"
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {tapdKey && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={ensureCard}
              disabled={busy}
              onChange={(e) => setEnsureCard(e.target.checked)}
            />
            同步生成/关联 Obsidian 任务卡，并指示 AI 完成后回填执行记录
          </label>
        )}
        {tapdKey && (designs.length > 0 || apis.length > 0) && (
          <details className="align-dispatch">
            <summary>
              设计稿 {designCount} 个、接口 {apiCount} 个将一并写入上下文
            </summary>
            {designs.map((d) => (
              <label key={d.url} className="checkbox">
                <input
                  type="checkbox"
                  checked={!skipDesigns.includes(d.url)}
                  onChange={(e) => toggle(d.url, e.target.checked, skipDesigns, setSkipDesigns)}
                />
                设计稿 · {d.name}
              </label>
            ))}
            {apis.map((a) => (
              <label key={a.target} className="checkbox">
                <input
                  type="checkbox"
                  checked={!skipApis.includes(a.target)}
                  onChange={(e) => toggle(a.target, e.target.checked, skipApis, setSkipApis)}
                />
                接口 · {a.title}
              </label>
            ))}
          </details>
        )}
        <p className="hint">
          {continuing
            ? '有打开的任务终端时直接返回该终端；否则在原目录启动 AI。'
            : `将在选定目录打开终端，并把任务卡及其上下文传给 ${WRITER_OPTIONS.find((o) => o.value === writer)?.label}。`}
        </p>
        {submitError && <p className="error-text" role="alert">{submitError}</p>}
        <div className="button-row">
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy || !projectAvailable || !bindingReady || !selection || !title.trim() || (!continuing && Boolean(tapdKey) && align.isPending)}
            onClick={() => void submit()}
          >
            {busy ? '正在准备终端…' : continuing ? '继续此任务' : mode === 'create' ? '创建并启动' : rebind ? '确认换目录并启动' : '在终端启动 AI'}
          </button>
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
