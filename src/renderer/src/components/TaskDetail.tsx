import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { returnsOwnerToCreator } from '../../../core/tapd/closing'
import { descriptionParts, isTapdImageUrl } from '../../../core/tapd/descriptionParts'
import { tapdShortId } from '../../../core/tapd/normalize'
import type { Prefs, Project, TapdBoard, TapdItem, TapdKind, TapdTransition } from '../../../shared/types'
import { ApiError, api, unwrap } from '../api'
import { statusTone } from '../format'
import { qk, noteLinkedClose, refreshTapdBoard, refreshWorktreeView, useCnbStatus, useCnbSummary, useMulticaByTapd, useMulticaLocalCatalog, useOpenMulticaIssue, useSavePrefs, useStatusAll, useTapdDetail, useTerminalBinding } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { AlignSection } from './AlignSection'
import { ISSUE_STATUS_LABELS } from './AgentsPage'
import { DispatchDialog } from './DispatchDialog'
import { TerminalDispatchDialog } from './TerminalDispatchDialog'
import { terminalTargetRevision } from './TerminalTargetFields'
import { CnbBadge } from './CnbCard'
import { KIND_LABELS, RepoSelect } from './TasksPage'

interface Props {
  itemKey: string
  projects: Project[]
  prefs?: Prefs
  onClose(): void
}

function displayId(kind: TapdKind, id: string, workspaceId: string): string | null {
  if (kind !== 'task' && kind !== 'bug') return null
  return tapdShortId(id, workspaceId)
}

function TaskPicture({ url, workspaceId }: { url: string; workspaceId: string }) {
  const tapd = isTapdImageUrl(url)
  const [broken, setBroken] = useState(false)
  const [preview, setPreview] = useState(false)
  const image = useQuery({
    queryKey: ['tapdImage', workspaceId, url],
    queryFn: () => unwrap(api.tapd.image(url, workspaceId)),
    enabled: tapd,
    staleTime: 10 * 60_000,
    retry: false
  })
  const src = tapd && image.data ? `data:${image.data.mime};base64,${image.data.base64}` : !tapd && !broken ? url : ''
  useEffect(() => {
    if (!preview) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setPreview(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [preview])
  if (!src) {
    return (
      <button className="btn btn-ghost task-picture-link" type="button" onClick={() => void api.app.openExternal(url)}>
        {tapd && image.isPending ? '图片加载中…' : `[图片] ${url}`}
      </button>
    )
  }
  return (
    <>
      <button type="button" className="task-picture-btn" title="放大预览" onClick={() => setPreview(true)}>
        <img className="task-picture" src={src} alt="" onError={() => setBroken(true)} />
      </button>
      {preview &&
        createPortal(
          <div className="modal-mask task-picture-mask" role="dialog" aria-label="图片预览" onMouseDown={(event) => event.target === event.currentTarget && setPreview(false)}>
            <img className="task-picture-full" src={src} alt="" />
            <button type="button" className="icon-btn task-picture-close" title="关闭" onClick={() => setPreview(false)}>
              ×
            </button>
          </div>,
          document.body
        )}
    </>
  )
}

function TaskDescription({ text, workspaceId }: { text: string; workspaceId: string }) {
  if (!text.trim()) return <div className="task-desc"><span className="muted">（无描述）</span></div>
  return (
    <div className="task-desc">
      {descriptionParts(text).map((part, index) =>
        part.kind === 'text' ? (
          <span key={index}>{part.text}</span>
        ) : (
          <TaskPicture key={`${part.url}-${index}`} url={part.url} workspaceId={workspaceId} />
        )
      )}
    </div>
  )
}

function linkedRepo(item: TapdItem, prefs?: Prefs): string | undefined {
  return item.iterationId ? prefs?.tapd?.iterationRepos?.[item.iterationId] : prefs?.tapd?.itemRepos?.[item.key]
}

function DispatchButton({
  item,
  description,
  repoId,
  prefs
}: {
  item: TapdItem
  description: string
  repoId: string | undefined
  prefs?: Prefs
}) {
  const existing = useMulticaByTapd(item.key)
  const catalog = useMulticaLocalCatalog()
  const openIssue = useOpenMulticaIssue()
  const draft = useUi((s) => s.dispatchDraft)
  const [open, setOpen] = useState(false)
  const [initialTitle, setInitialTitle] = useState<string | undefined>()

  useEffect(() => {
    if (draft?.tapdKey !== item.key) return
    if (existing.data) {
      toast.failure('这张单已经派过')
      useUi.getState().clearDispatchDraft()
      return
    }
    if (existing.isPending || !catalog.data) return
    setInitialTitle(draft.title)
    setOpen(true)
    useUi.getState().clearDispatchDraft()
  }, [draft, item.key, existing.data, existing.isPending, catalog.data])

  if (existing.data) {
    const status = existing.data.status
    const statusLabel = ISSUE_STATUS_LABELS[status] ?? status
    return (
      <button
        className="btn"
        title={`${existing.data.identifier} · ${statusLabel}`}
        onClick={() => openIssue(existing.data!.identifier, existing.data!.url)}
      >
        <span className={`dot dot-issue status-${status}`} />
        已派单 {existing.data.identifier}
      </button>
    )
  }
  const error = existing.error ?? catalog.error
  return (
    <>
      <button
        className="btn"
        disabled={existing.isPending || !catalog.data}
        title={error ? `本机 Multica 不可用：${error.message}` : undefined}
        onClick={() => setOpen(true)}
      >
        派给智能体
      </button>
      {open && catalog.data && (
        <DispatchDialog
          item={item}
          initialDescription={description}
          repoId={repoId}
          catalog={catalog.data}
          prefs={prefs}
          initialTitle={initialTitle}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

export function TaskDetail({ itemKey, projects, prefs, onClose }: Props) {
  const qc = useQueryClient()
  const detail = useTapdDetail(itemKey)
  const terminalBinding = useTerminalBinding(itemKey).data
  const savePrefs = useSavePrefs()
  const focusProject = useUi((s) => s.focusProject)
  const setTaskKey = useUi((s) => s.setTaskKey)
  const [confirming, setConfirming] = useState<TapdTransition | null>(null)
  const [remark, setRemark] = useState('')
  const [terminalDispatchOpen, setTerminalDispatchOpen] = useState(false)
  const [openingGit, setOpeningGit] = useState(false)
  const [busy, setBusy] = useState(false)
  const git = useStatusAll(projects.length > 0)
  const cnbStatus = useCnbStatus()
  const cnbSummary = useCnbSummary(Boolean(cnbStatus.data?.hasToken))

  const head = (
    <div className="task-detail-head">
      <span className="muted mono">{itemKey}</span>
      <span className="spacer" />
      <button className="icon-btn" title="关闭" onClick={onClose}>
        ×
      </button>
    </div>
  )
  if (detail.isPending) return <aside className="task-detail">{head}<p className="hint">读取详情…</p></aside>
  if (detail.isError) {
    return (
      <aside className="task-detail">
        {head}
        <p className="error-text">{detail.error.message}</p>
      </aside>
    )
  }

  const { item, description, transitions, card } = detail.data
  const shortId = displayId(item.kind, item.id, item.workspaceId)
  const repoId = linkedRepo(item, prefs)
  const repo = projects.find((p) => p.id === repoId)
  const repoGit = repo ? git.data?.[repo.id] : undefined
  const repoBuild = repo ? cnbSummary.data?.find((entry) => entry.projectId === repo.id) : undefined

  const createCard = async () => {
    if (!repo) return
    setBusy(true)
    try {
      const rel = await unwrap(api.tapd.createCard(item.key, repo.id))
      toast.success('任务卡已就绪', rel)
      await qc.invalidateQueries({ queryKey: qk.tapdDetail(item.key) })
    } catch (e) {
      toast.error(e, '生成任务卡失败')
    }
    setBusy(false)
  }

  const openCard = async () => {
    if (!card) return
    try {
      await unwrap(api.tapd.openCard(card))
    } catch (e) {
      toast.error(e, '打开任务卡失败')
    }
  }

  const viewTerminalWorktree = async () => {
    setOpeningGit(true)
    try {
      const { projectId, prefs: next } = await unwrap(api.tapd.terminalGitView(item.key))
      qc.setQueryData(qk.prefs, next)
      await refreshWorktreeView(qc, projectId)
      focusProject(projectId)
    } catch (e) {
      toast.error(e, '无法在 Git 中查看任务目录')
    } finally {
      setOpeningGit(false)
    }
  }

  const finishTransition = async () => {
    setConfirming(null)
    setRemark('')
    await refreshTapdBoard(qc, false)
    const board = qc.getQueryData<TapdBoard>(qk.tapdBoard)
    if (board?.items.some((i) => i.key === item.key)) {
      await qc.invalidateQueries({ queryKey: qk.tapdDetail(item.key) })
    } else {
      setTaskKey(null)
    }
  }

  const transition = async (t: TapdTransition) => {
    setBusy(true)
    try {
      const result = await unwrap(api.tapd.transition(item.key, t.to, remark))
      if (result.commentError) toast.error(new ApiError(result.commentError.code, result.commentError.message, result.commentError.detail))
      else toast.success(`已流转为「${t.label}」`, item.title)
      await noteLinkedClose(qc, result)
      await finishTransition()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TAPD_COMMENT_FAILED') {
        toast.error(e)
        await finishTransition()
      } else {
        toast.error(e, '流转失败')
      }
    }
    setBusy(false)
  }

  return (
    <aside className="task-detail">
      {head}
      <h2 className="task-detail-title">
        <span className={`kind-badge ${item.kind}`}>{KIND_LABELS[item.kind]}</span> {item.title}
      </h2>
      <dl className="confirm-list">
        {shortId && (
          <>
            <dt>ID</dt>
            <dd className="mono">{shortId}</dd>
          </>
        )}
        <dt>项目</dt>
        <dd>{item.workspaceName}</dd>
        <dt>状态</dt>
        <dd>
          <span className={`task-status st-${statusTone(item.statusLabel)}`}>{item.statusLabel}</span>
        </dd>
        <dt>迭代</dt>
        <dd>{item.iterationId ? (item.iterationName ?? item.iterationId) : '未规划迭代'}</dd>
        <dt>处理人</dt>
        <dd>{item.owners.join('、') || '—'}</dd>
        {item.priority && (
          <>
            <dt>优先级</dt>
            <dd>{item.priority}</dd>
          </>
        )}
        <dt>更新</dt>
        <dd className="mono">{item.modified}</dd>
        <dt>仓库</dt>
        <dd>
          {item.iterationId ? (
            <span>{repo ? repo.name : '未关联'}<span className="muted">（按迭代关联，在分组标题处修改）</span></span>
          ) : (
            <RepoSelect
              value={repoId}
              projects={projects}
              onChange={(id) => savePrefs.mutate({ tapd: { itemRepos: { [item.key]: id } } })}
            />
          )}
        </dd>
        {repoGit?.ok && (
          <>
            <dt>分支</dt>
            <dd className="mono">
              {repoGit.data.branch ?? '游离头'}
              {repoGit.data.changes ? ` · 未提交 ${repoGit.data.changes}` : ''}
            </dd>
          </>
        )}
        {repoBuild && (
          <>
            <dt>构建</dt>
            <dd>
              <CnbBadge item={repoBuild} />
            </dd>
          </>
        )}
      </dl>

      <div className="button-row wrap">
        <button className="btn" onClick={() => api.app.openExternal(item.url)}>
          在 TAPD 打开
        </button>
        <button className="btn" disabled={!repo} title={repo ? undefined : '先关联仓库'} onClick={() => repo && focusProject(repo.id)}>
          去仓库
        </button>
        {card ? (
          <button className="btn" onClick={openCard} title={card}>
            在 Obsidian 打开
          </button>
        ) : (
          <button className="btn" disabled={!repo || busy} title={repo ? undefined : '先关联仓库，任务卡写到对应项目目录'} onClick={createCard}>
            生成任务卡
          </button>
        )}
        <DispatchButton item={item} description={description} repoId={repoId} prefs={prefs} />
        <button
          className="btn btn-primary"
          disabled={!terminalBinding && !projects.some((p) => p.available)}
          title="在底部终端拉起 Claude / Codex / cursor-agent 处理该任务"
          onClick={() => setTerminalDispatchOpen(true)}
        >
          {terminalBinding ? '继续终端任务' : '派给终端 AI'}
        </button>
        {terminalBinding && (
          <button className="btn" type="button" disabled={openingGit} onClick={() => void viewTerminalWorktree()}>
            {openingGit ? '正在打开 Git…' : '在 Git 中查看'}
          </button>
        )}
      </div>
      {terminalBinding && (
        <p className="hint" style={{ overflowWrap: 'anywhere' }}>
          终端执行目录：{terminalTargetRevision(terminalBinding)} · {terminalBinding.cwd}
        </p>
      )}
      {terminalDispatchOpen && (
        <TerminalDispatchDialog
          key={item.key}
          tapdKey={item.key}
          initialTitle={item.title}
          initialDescription={description}
          defaultProjectId={repoId}
          projects={projects}
          onClose={() => setTerminalDispatchOpen(false)}
        />
      )}

      {transitions.length > 0 && (
        <div className="task-transitions">
          <span className="muted">流转到</span>
          {transitions.map((t) => (
            <button
              key={t.to}
              className="btn btn-small"
              disabled={busy || t.blockedBy.length > 0}
              title={t.blockedBy.length ? `需要填写：${t.blockedBy.join('、')}，请在 TAPD 中操作` : undefined}
              onClick={() => {
                setRemark('')
                setConfirming(t)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <h3>描述</h3>
      <TaskDescription text={description} workspaceId={item.workspaceId} />
      <AlignSection tapdKey={item.key} />

      {confirming && (
        <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && !busy && setConfirming(null)}>
          <div className="modal form" onKeyDown={(e) => e.key === 'Escape' && !busy && setConfirming(null)}>
            <h2>确认流转</h2>
            <dl className="confirm-list">
              <dt>单号</dt>
              <dd className="mono">{shortId ?? item.id}</dd>
              <dt>标题</dt>
              <dd>{item.title}</dd>
              <dt>状态</dt>
              <dd>
                {item.statusLabel} → <strong>{confirming.label}</strong>
              </dd>
            </dl>
            <label>
              备注
              <textarea
                autoFocus
                rows={3}
                value={remark}
                disabled={busy}
                placeholder="可选，留空则只改状态"
                onChange={(e) => setRemark(e.target.value)}
              />
            </label>
            <p className="hint">
              会直接修改 TAPD 上的单子状态。填写的备注会写成这条单的评论。
              {returnsOwnerToCreator(confirming.to, confirming.label) ? '处理人会改为这张单的创建人。' : ''}
            </p>
            <div className="button-row">
              <button className="btn btn-primary" disabled={busy} onClick={() => transition(confirming)}>
                {busy ? '提交中…' : '确认流转'}
              </button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirming(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
