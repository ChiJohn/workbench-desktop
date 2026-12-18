import { useEffect, useState, type FormEvent } from 'react'
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { GitStashEntry, ReportWriter, WorktreeChange } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, useGitDiff } from '../queries'
import { toast } from '../stores/toast'
import { DiffView } from './DiffView'
import { WRITER_OPTIONS } from './ReportsPage'

const COMMIT_WRITER_KEY = 'wb.commitWriter'

export function loadCommitWriter(): ReportWriter {
  try {
    const saved = localStorage.getItem(COMMIT_WRITER_KEY)
    return saved === 'cursor' || saved === 'codex' ? saved : 'claude'
  } catch {
    return 'claude'
  }
}

export function saveCommitWriter(writer: ReportWriter): void {
  try {
    localStorage.setItem(COMMIT_WRITER_KEY, writer)
  } catch {
    // ignore
  }
}

interface Props {
  projectId: string
  active: boolean
  changes: UseQueryResult<WorktreeChange[]>
  stashes: UseQueryResult<GitStashEntry[]>
  onRefresh(): Promise<void>
}

export function WorktreePanel({ projectId, active, changes, stashes, onRefresh }: Props) {
  const qc = useQueryClient()
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const diff = useGitDiff(projectId, active ? viewing : null)
  const [commitMsg, setCommitMsg] = useState('')
  const [writer, setWriter] = useState<ReportWriter>(loadCommitWriter)
  const [stashNote, setStashNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [generatingMsg, setGeneratingMsg] = useState(false)

  const files = changes.data ?? []
  const stashList = stashes.data ?? []

  useEffect(() => {
    if (!changes.data) return
    setSelected((prev) => {
      if (prev === null) return new Set(changes.data.map((c) => c.path))
      const valid = new Set(changes.data.map((c) => c.path))
      return new Set([...prev].filter((p) => valid.has(p)))
    })
    setViewing((prev) => (prev && changes.data.some((c) => c.path === prev) ? prev : null))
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

  const refreshAll = onRefresh

  const generateAiCommitMsg = async () => {
    if (generatingMsg || busy || chosen.length === 0) return
    setGeneratingMsg(true)
    try {
      const msg = await unwrap(api.git.generateCommitMsg(projectId, chosen, writer))
      setCommitMsg(msg)
      toast.success('已生成提交信息，确认后可提交')
    } catch (err) {
      toast.error(err, 'AI 生成提交信息失败')
    } finally {
      setGeneratingMsg(false)
    }
  }

  const submitCommit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || generatingMsg || chosen.length === 0 || !commitMsg.trim()) return
    setBusy(true)
    try {
      const hash = await unwrap(api.git.commit(projectId, chosen, commitMsg.trim()))
      toast.success(`已提交 ${hash}（${chosen.length} 个文件）`)
      setCommitMsg('')
      setViewing(null)
      setSelected(null)
      await refreshAll()
    } catch (err) {
      toast.error(err, '提交失败')
    } finally {
      setBusy(false)
    }
  }

  const doDiscard = async (targets: string[], label: string) => {
    if (busy || generatingMsg || targets.length === 0) return
    if (
      !window.confirm(
        `确认撤销${label}的本地改动？\n\n已跟踪文件将恢复到 HEAD，未跟踪的新文件将被删除，此操作不可恢复。`
      )
    ) {
      return
    }
    setBusy(true)
    try {
      await unwrap(api.git.discard(projectId, targets))
      toast.success(`已撤销 ${targets.length} 个文件的改动`)
      if (viewing && targets.includes(viewing)) setViewing(null)
      await refreshAll()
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
      await unwrap(api.git.stashPush(projectId, stashNote?.trim() || undefined))
      toast.success('已贮藏当前工作区改动')
      setStashNote(null)
      setViewing(null)
      setSelected(null)
      await refreshAll()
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
      await unwrap(api.git.stashPop(projectId, index))
      toast.success(`已弹出 ${ref}`)
      setSelected(null)
      await refreshAll()
    } catch (err) {
      toast.error(err, `弹出 ${ref} 失败`)
      await refreshAll()
    } finally {
      setBusy(false)
    }
  }

  const doStashDrop = async (index: number, ref: string, msg: string) => {
    if (busy) return
    if (!window.confirm(`确认丢弃贮藏 ${ref}？\n\n${msg}\n丢弃后无法恢复。`)) return
    setBusy(true)
    try {
      await unwrap(api.git.stashDrop(projectId, index))
      toast.success(`已丢弃 ${ref}`)
      await qc.invalidateQueries({ queryKey: qk.gitStashes(projectId) })
    } catch (err) {
      toast.error(err, '丢弃贮藏失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {changes.isPending && <p className="hint">读取本地改动…</p>}
      {changes.isError && <p className="error-text">{changes.error.message}</p>}
      {changes.data && files.length === 0 && <p className="muted">工作区干净，没有未提交的改动。</p>}

      {files.length > 0 && (
        <>
          <div className="worktree-list-bar">
            <span className="hint">已勾选 {chosen.length} / {files.length} 个文件</span>
            <button className="btn btn-small btn-ghost" type="button" onClick={toggleAll}>
              {allSelected ? '取消全选' : '全选'}
            </button>
          </div>
          <div className="change-list">
            {files.map((f) => {
              const isOpen = viewing === f.path
              return (
                <div key={f.path} className="change-item">
                  <div
                    className={`change-row${isOpen ? ' selected' : ''}`}
                    onClick={() => setViewing(isOpen ? null : f.path)}
                  >
                    <input
                      type="checkbox"
                      checked={selected?.has(f.path) ?? false}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleFile(f.path)}
                    />
                    <span className="card-arrow muted">{isOpen ? '▾' : '▸'}</span>
                    <span className="mono change-code">{f.code.replace(/ /g, '·')}</span>
                    <span className="mono change-path" title="点击展开或收起 diff">
                      {f.path}
                    </span>
                    <button
                      className="btn btn-small btn-ghost"
                      type="button"
                      disabled={busy || generatingMsg}
                      title="放弃该文件的本地修改"
                      onClick={(e) => {
                        e.stopPropagation()
                        void doDiscard([f.path], `「${f.path}」`)
                      }}
                    >
                      撤销
                    </button>
                  </div>
                  {isOpen && (
                    <div className="change-diff-inline">
                      {diff.isPending ? (
                        <p className="hint">读取 diff…</p>
                      ) : diff.isError ? (
                        <p className="error-text">{diff.error.message}</p>
                      ) : (
                        <DiffView text={diff.data ?? ''} />
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <form className="worktree-commit-row" onSubmit={(e) => void submitCommit(e)}>
            <textarea
              className="worktree-commit-input"
              rows={commitMsg.includes('\n') ? 3 : 1}
              value={commitMsg}
              disabled={busy || generatingMsg}
              placeholder="输入提交信息，或点下方「AI 生成」自动根据勾选文件预填（只 commit 不 push）"
              onChange={(e) => setCommitMsg(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!e.shiftKey && !commitMsg.includes('\n')))) {
                  e.preventDefault()
                  void submitCommit()
                }
              }}
            />
            <div className="worktree-commit-actions">
            <select
              value={writer}
              disabled={busy || generatingMsg}
              title="选择生成提交信息的 AI 工具"
              onChange={(e) => {
                const next = e.target.value as ReportWriter
                setWriter(next)
                saveCommitWriter(next)
              }}
            >
              {WRITER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              className="btn"
              type="button"
              disabled={busy || generatingMsg || chosen.length === 0}
              title={chosen.length === 0 ? '请先勾选要提交的文件' : '根据勾选文件的 diff 自动生成提交信息'}
              onClick={() => void generateAiCommitMsg()}
            >
              {generatingMsg ? 'AI 生成中…' : 'AI 生成'}
            </button>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={busy || generatingMsg || chosen.length === 0 || !commitMsg.trim()}
            >
              {busy ? '处理中…' : `提交选中 (${chosen.length})`}
            </button>
            {stashNote === null ? (
              <button className="btn" type="button" disabled={busy || generatingMsg} onClick={() => setStashNote('')}>
                贮藏全部
              </button>
            ) : null}
            <button
              className="btn btn-danger"
              type="button"
              disabled={busy || generatingMsg || chosen.length === 0}
              title="放弃所有已勾选文件的本地修改"
              onClick={() => void doDiscard(chosen, `选中的 ${chosen.length} 个文件`)}
            >
              撤销选中
            </button>
            </div>
          </form>

          {stashNote !== null && (
            <form className="worktree-commit-row" onSubmit={(e) => void doStashPush(e)}>
              <input
                autoFocus
                value={stashNote}
                disabled={busy}
                placeholder="可选贮藏备注（留空用默认 WIP 说明）"
                onChange={(e) => setStashNote(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setStashNote(null)}
              />
              <div className="worktree-commit-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  确认贮藏
                </button>
                <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setStashNote(null)}>
                  取消
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {stashList.length > 0 && (
        <div className="stash-section">
          <div className="hint">已贮藏（{stashList.length}）：</div>
          <div className="change-list">
            {stashList.map((s) => (
              <div key={s.ref} className="stash-row">
                <span className="mono muted">{s.ref}</span>
                <span className="stash-msg" title={s.message}>
                  {s.message}
                </span>
                <span className="muted">{s.age}</span>
                <button
                  className="btn btn-small"
                  type="button"
                  disabled={busy}
                  onClick={() => void doStashPop(s.index, s.ref)}
                >
                  弹出恢复
                </button>
                <button
                  className="btn btn-small btn-ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => void doStashDrop(s.index, s.ref, s.message)}
                >
                  丢弃
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
