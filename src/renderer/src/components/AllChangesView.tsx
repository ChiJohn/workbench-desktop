import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { formatDiffNotes, type DiffNote } from '../../../shared/pairDiff'
import type { WorktreeChange } from '../../../shared/types'
import { qk, useGitChanges, useGitDiff } from '../queries'
import { insertIntoTerminal } from '../sendToTerminal'
import { useUi } from '../stores/ui'
import { DiffView } from './DiffView'

function CombinedFileSection({
  projectId,
  file,
  collapsed,
  onToggle,
  notes,
  onAddNote,
  onRemoveNote
}: {
  projectId: string
  file: WorktreeChange
  collapsed: boolean
  onToggle(): void
  notes: DiffNote[]
  onAddNote(note: Omit<DiffNote, 'id'>): void
  onRemoveNote(id: string): void
}) {
  const openInspector = useUi((s) => s.openInspector)
  const diff = useGitDiff(projectId, file.path)
  const badge = file.code.trim().slice(-1) || 'M'

  return (
    <div className="combined-diff-file">
      <div className="combined-diff-head" onClick={onToggle}>
        <span className="muted">{collapsed ? '▸' : '▾'}</span>
        <span className={`file-git-badge badge-${badge === '?' ? 'u' : badge.toLowerCase()}`}>{badge}</span>
        <span className="mono ellipsis combined-diff-path">{file.path}</span>
        {notes.length > 0 && <span className="tag-pill">{notes.length} 批注</span>}
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small btn-ghost"
          onClick={(e) => {
            e.stopPropagation()
            openInspector('file', projectId, file.path)
          }}
        >
          原文
        </button>
      </div>
      {!collapsed && (
        <div className="combined-diff-body">
          {diff.isPending && <p className="hint file-tree-note">读取 Diff…</p>}
          {diff.isError && <p className="error-text file-tree-note">{diff.error.message}</p>}
          {diff.data !== undefined && (
            <DiffView
              text={diff.data}
              file={file.path}
              notes={notes}
              onAddNote={onAddNote}
              onRemoveNote={onRemoveNote}
            />
          )}
        </div>
      )}
    </div>
  )
}

export function AllChangesView({ projectId }: { projectId: string }) {
  const qc = useQueryClient()
  const changes = useGitChanges(projectId)
  const files = changes.data ?? []
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})
  const [notesByFile, setNotesByFile] = useState<Record<string, DiffNote[]>>({})

  const allNotes = Object.values(notesByFile).flat()

  const addNote = (path: string, note: Omit<DiffNote, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setNotesByFile((prev) => ({ ...prev, [path]: [...(prev[path] ?? []), { ...note, id }] }))
  }

  const removeNote = (path: string, id: string) => {
    setNotesByFile((prev) => ({ ...prev, [path]: (prev[path] ?? []).filter((n) => n.id !== id) }))
  }

  const collapseAll = () => {
    const next: Record<string, boolean> = {}
    for (const f of files) next[f.path] = true
    setCollapsedMap(next)
  }

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.gitChanges(projectId) })
    void qc.invalidateQueries({ queryKey: ['gitDiff', projectId] })
  }

  return (
    <div className="inspector-view">
      <div className="inspector-head">
        <span className="inspector-badge">All Changes</span>
        <span className="hint tnum">{files.length} 个改动文件</span>
        <div className="inspector-actions">
          {allNotes.length > 0 && (
            <>
              <button
                type="button"
                className="btn btn-small btn-primary"
                onClick={() => void insertIntoTerminal(formatDiffNotes(allNotes), `${allNotes.length} 条 Diff 批注`)}
              >
                发送批注到终端（{allNotes.length}）
              </button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setNotesByFile({})}>
                清空批注
              </button>
            </>
          )}
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setCollapsedMap({})}>展开全部</button>
          <button type="button" className="btn btn-small btn-ghost" onClick={collapseAll}>折叠全部</button>
          <button type="button" className="btn btn-small btn-ghost" onClick={refresh}>刷新</button>
        </div>
      </div>
      <div className="inspector-body inspector-diff-body">
        {changes.isPending && <p className="hint file-tree-note">读取改动列表…</p>}
        {changes.isError && <p className="error-text file-tree-note">{changes.error.message}</p>}
        {changes.data && files.length === 0 && (
          <p className="hint file-tree-note">工作区干净，没有未提交的改动。</p>
        )}
        {files.map((file) => (
          <CombinedFileSection
            key={file.path}
            projectId={projectId}
            file={file}
            collapsed={Boolean(collapsedMap[file.path])}
            onToggle={() => setCollapsedMap((prev) => ({ ...prev, [file.path]: !prev[file.path] }))}
            notes={notesByFile[file.path] ?? []}
            onAddNote={(n) => addNote(file.path, n)}
            onRemoveNote={(id) => removeNote(file.path, id)}
          />
        ))}
      </div>
    </div>
  )
}