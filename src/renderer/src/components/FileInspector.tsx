import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDiffNotes, type DiffNote } from '../../../shared/pairDiff'
import type { ProjectFilePreview } from '../../../shared/types'
import { api, unwrap } from '../api'
import { qk, useGitDiff } from '../queries'
import { insertIntoTerminal } from '../sendToTerminal'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { DiffView } from './DiffView'
import { SimpleMarkdown, formatSize, quoteForTerminal } from './ProjectFilesPanel'

function basename(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || p
}

export function FileInspectorTabs({ projectId }: { projectId: string }) {
  const inspectorTabs = useUi((s) => s.inspectorTabs)
  const activeKey = useUi((s) => s.activeInspectorKey)
  const setActive = useUi((s) => s.setActiveInspector)
  const closeTab = useUi((s) => s.closeInspectorTab)
  const tabs = inspectorTabs.filter((t) => t.projectId === projectId)
  if (tabs.length === 0) return null

  const overviewActive = !activeKey || !tabs.some((t) => t.key === activeKey)

  return (
    <div className="inspector-tabbar" role="tablist" aria-label="主区预览标签">
      <button
        type="button"
        role="tab"
        aria-selected={overviewActive}
        className={`inspector-tab${overviewActive ? ' active' : ''}`}
        onClick={() => setActive(null)}
      >
        <span>项目概览</span>
      </button>
      {tabs.map((tab) => {
        const on = !overviewActive && activeKey === tab.key
        return (
          <div
            key={tab.key}
            className={`inspector-tab${on ? ' active' : ''}`}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                closeTab(tab.key)
              }
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={on}
              className="inspector-tab-btn"
              title={`${tab.kind === 'diff' ? 'Diff' : '文件'} · ${tab.path}（Ctrl+W 关闭）`}
              onClick={() => setActive(tab.key)}
            >
              {tab.kind === 'diff' && <span className="inspector-kind-diff" aria-hidden="true">±</span>}
              <span className="ellipsis">{basename(tab.path)}</span>
            </button>
            <button
              type="button"
              className="inspector-tab-close"
              title="关闭标签（Ctrl+W）"
              aria-label={`关闭 ${tab.path}`}
              onClick={() => closeTab(tab.key)}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function FileInspectorView({
  kind,
  projectId,
  path,
  commitHash
}: {
  kind: 'file' | 'diff'
  projectId: string
  path: string
  commitHash?: string
}) {
  if (kind === 'file') return <FilePreviewFull projectId={projectId} path={path} />
  return <DiffInspectorFull projectId={projectId} path={path} commitHash={commitHash} />
}

function FilePreviewFull({ projectId, path }: { projectId: string; path: string }) {
  const [mdMode, setMdMode] = useState<'preview' | 'raw'>('preview')
  const previewQuery = useQuery({
    queryKey: ['projectFilePreview', projectId, path],
    queryFn: () => unwrap(api.files.read(projectId, path)),
    retry: false
  })

  const copyRelative = async () => {
    try {
      await navigator.clipboard.writeText(path)
      toast.success('已复制相对路径', path)
    } catch (e) {
      toast.error(e, '复制失败')
    }
  }

  const copyAbsolute = async () => {
    try {
      const abs = await unwrap(api.files.resolve(projectId, path))
      await navigator.clipboard.writeText(abs)
      toast.success('已复制绝对路径', abs)
    } catch (e) {
      toast.error(e, '复制失败')
    }
  }

  const renderBody = (preview: ProjectFilePreview) => {
    if (preview.kind === 'binary') {
      return <div className="file-preview-empty muted">{preview.reason}（{formatSize(preview.size)}）</div>
    }
    if (preview.kind === 'image') {
      return (
        <div className="file-preview-image">
          <img src={preview.dataUrl} alt={preview.path} />
          <div className="hint">{preview.mime} · {formatSize(preview.size)}</div>
        </div>
      )
    }
    if (preview.isMarkdown && mdMode === 'preview') {
      return (
        <div className="inspector-md-wrap">
          <SimpleMarkdown text={preview.text} />
          {preview.truncated && <p className="hint file-preview-trunc">文件超过 200KB，仅展示前 200KB。</p>}
        </div>
      )
    }
    const lines = preview.text.split('\n')
    return (
      <div className="file-preview-code mono">
        {lines.map((line, i) => (
          <div key={i} className="file-code-line">
            <span className="file-code-no">{i + 1}</span>
            <span className="file-code-text">{line || ' '}</span>
          </div>
        ))}
        {preview.truncated && <div className="hint file-preview-trunc">文件超过 200KB，仅展示前 200KB。</div>}
      </div>
    )
  }

  return (
    <div className="inspector-view">
      <div className="inspector-head">
        <span className="mono ellipsis inspector-path" title={path}>{path}</span>
        {previewQuery.data && <span className="hint tnum">{formatSize(previewQuery.data.size)}</span>}
        <div className="inspector-actions">
          {previewQuery.data?.kind === 'text' && previewQuery.data.isMarkdown && (
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => setMdMode((m) => (m === 'preview' ? 'raw' : 'preview'))}
            >
              {mdMode === 'preview' ? '原文' : '预览'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-small btn-primary"
            onClick={() => void insertIntoTerminal(quoteForTerminal(path), path)}
          >
            填入终端
          </button>
          <button type="button" className="btn btn-small" onClick={() => void copyRelative()}>复制相对路径</button>
          <button type="button" className="btn btn-small" onClick={() => void copyAbsolute()}>复制绝对路径</button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void unwrap(api.files.openInCursor(projectId, path)).catch((e) => toast.error(e, '无法用 Cursor 打开'))}
          >
            Cursor 打开
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void unwrap(api.files.reveal(projectId, path)).catch((e) => toast.error(e, '无法定位文件'))}
          >
            资源管理器
          </button>
        </div>
      </div>
      <div className="inspector-body">
        {previewQuery.isPending && <p className="hint file-tree-note">读取文件…</p>}
        {previewQuery.isError && <p className="error-text file-tree-note">{previewQuery.error.message}</p>}
        {previewQuery.data && renderBody(previewQuery.data)}
      </div>
    </div>
  )
}

function DiffInspectorFull({ projectId, path, commitHash }: { projectId: string; path: string; commitHash?: string }) {
  const qc = useQueryClient()
  const openInspector = useUi((s) => s.openInspector)
  const workingDiff = useGitDiff(projectId, commitHash ? '' : path)
  const commitDiff = useQuery({
    queryKey: ['gitFileDiff', projectId, commitHash ?? '', path],
    queryFn: () => unwrap(api.git.fileDiff(projectId, commitHash as string, path)),
    enabled: Boolean(commitHash),
    retry: false
  })
  const diff = commitHash ? commitDiff : workingDiff
  const [notesByFile, setNotesByFile] = useState<Record<string, DiffNote[]>>({})
  const key = `${projectId}:${commitHash ?? 'work'}:${path}`
  const notes = notesByFile[key] ?? []

  const addNote = (note: Omit<DiffNote, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setNotesByFile((prev) => ({ ...prev, [key]: [...(prev[key] ?? []), { ...note, id }] }))
  }

  const removeNote = (id: string) => {
    setNotesByFile((prev) => ({ ...prev, [key]: (prev[key] ?? []).filter((n) => n.id !== id) }))
  }

  const clearNotes = () => {
    setNotesByFile((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const sendNotes = async () => {
    if (notes.length === 0) return
    const prompt = formatDiffNotes(notes)
    await insertIntoTerminal(prompt, `${notes.length} 条 Diff 批注`)
  }

  return (
    <div className="inspector-view">
      <div className="inspector-head">
        <span className="inspector-badge">{commitHash ? `Diff ${commitHash.slice(0, 7)}` : 'Diff'}</span>
        <span className="mono ellipsis inspector-path" title={path}>{path}</span>
        <div className="inspector-actions">
          {notes.length > 0 && (
            <>
              <button type="button" className="btn btn-small btn-primary" onClick={() => void sendNotes()}>
                发送批注到终端（{notes.length}）
              </button>
              <button type="button" className="btn btn-small btn-ghost" onClick={clearNotes}>
                清空批注
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-small"
            onClick={() => openInspector('file', projectId, path)}
          >
            打开原文件
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void unwrap(api.files.openInCursor(projectId, path)).catch((e) => toast.error(e, '无法用 Cursor 打开'))}
          >
            Cursor 打开
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => void qc.invalidateQueries({ queryKey: qk.gitDiff(projectId, path) })}
          >
            刷新
          </button>
        </div>
      </div>
      <div className="inspector-body inspector-diff-body">
        {diff.isPending && <p className="hint file-tree-note">读取 Diff…</p>}
        {diff.isError && <p className="error-text file-tree-note">{diff.error.message}</p>}
        {diff.data !== undefined && (
          <DiffView
            text={diff.data}
            file={path}
            notes={notes}
            onAddNote={addNote}
            onRemoveNote={removeNote}
          />
        )}
      </div>
    </div>
  )
}
