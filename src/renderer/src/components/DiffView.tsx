import { useState } from 'react'
import { pairDiff, type DiffNote, type DiffRow } from '../../../shared/pairDiff'

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function sideTone(row: DiffRow, side: 'left' | 'right', filled: boolean): string {
  if (!filled) return 'diff-empty'
  if (row.kind === 'change') return side === 'left' ? 'diff-del' : 'diff-add'
  if (row.kind === 'del') return 'diff-del'
  if (row.kind === 'add') return 'diff-add'
  return ''
}

function sideHtml(row: DiffRow, side: 'left' | 'right'): string {
  const text = side === 'left' ? row.left : row.right
  const no = side === 'left' ? row.leftNo : row.rightNo
  const filled = text !== undefined
  return `<div class="diff-side ${sideTone(row, side, filled)}"><span class="diff-no">${no ?? ''}</span><span class="diff-text">${filled ? escapeHtml(text) || ' ' : ''}</span></div>`
}

interface DiffViewProps {
  text: string
  file?: string
  notes?: readonly DiffNote[]
  onAddNote?: (note: Omit<DiffNote, 'id'>) => void
  onRemoveNote?: (id: string) => void
}

/** 左右对照。只读场景整段一次写入；传入 onAddNote 时启用行内批注。 */
export function DiffView({ text, file, notes, onAddNote, onRemoveNote }: DiffViewProps) {
  const [draft, setDraft] = useState<{ side: 'left' | 'right'; line: number; code: string; text: string } | null>(null)

  if (!text.trim()) {
    return <div className="diff-view muted">（无文本差异，可能仅换行符或文件权限变更）</div>
  }
  const parsed = pairDiff(text)
  if (parsed.binary) return <div className="diff-view muted">二进制文件，无法并排比较</div>
  if (parsed.rows.length === 0) {
    return <div className="diff-view muted">（无文本差异，可能仅换行符或文件权限变更）</div>
  }

  if (!onAddNote || !file) {
    const html = parsed.rows
      .map((row) =>
        row.kind === 'file' || row.kind === 'hunk'
          ? `<div class="diff-meta">${escapeHtml(row.text ?? '')}</div>`
          : `<div class="diff-pair">${sideHtml(row, 'left')}${sideHtml(row, 'right')}</div>`
      )
      .join('')
    const more = parsed.truncated ? '<div class="diff-meta">后面的差异已省略</div>' : ''
    return <div className="diff-view diff-split" dangerouslySetInnerHTML={{ __html: html + more }} />
  }

  const notesByKey = new Map<string, DiffNote[]>()
  for (const note of notes ?? []) {
    const key = `${note.side}:${note.line}`
    const list = notesByKey.get(key) ?? []
    list.push(note)
    notesByKey.set(key, list)
  }

  const submitDraft = () => {
    if (!draft) return
    const comment = draft.text.trim()
    if (!comment) return
    onAddNote({ file, side: draft.side, line: draft.line, code: draft.code, comment })
    setDraft(null)
  }

  const renderSide = (row: DiffRow, side: 'left' | 'right') => {
    const code = side === 'left' ? row.left : row.right
    const line = side === 'left' ? row.leftNo : row.rightNo
    const filled = code !== undefined && line !== undefined
    return (
      <div className={`diff-side diff-side-annotatable ${sideTone(row, side, filled)}`}>
        {filled ? (
          <button
            type="button"
            className="diff-add-note-btn"
            title={`在 L${line}（${side === 'left' ? '旧' : '新'}）添加批注`}
            aria-label={`在 ${side === 'left' ? '旧' : '新'} 第 ${line} 行添加批注`}
            onClick={() => setDraft({ side, line, code, text: '' })}
          >
            +
          </button>
        ) : (
          <span className="diff-add-note-spacer" aria-hidden="true" />
        )}
        <span className="diff-no">{line ?? ''}</span>
        <span className="diff-text">{filled ? code || ' ' : ''}</span>
      </div>
    )
  }

  return (
    <div className="diff-view diff-split diff-interactive">
      {parsed.rows.map((row, idx) => {
        if (row.kind === 'file' || row.kind === 'hunk') {
          return (
            <div key={`m-${idx}`} className="diff-meta">
              {row.text ?? ''}
            </div>
          )
        }
        const leftNotes = row.leftNo !== undefined ? notesByKey.get(`left:${row.leftNo}`) ?? [] : []
        const rightNotes = row.rightNo !== undefined ? notesByKey.get(`right:${row.rightNo}`) ?? [] : []
        const rowNotes = [...leftNotes, ...rightNotes]
        const editingHere =
          draft &&
          ((draft.side === 'left' && draft.line === row.leftNo) || (draft.side === 'right' && draft.line === row.rightNo))

        return (
          <div key={`r-${idx}`}>
            <div className="diff-pair">
              {renderSide(row, 'left')}
              {renderSide(row, 'right')}
            </div>
            {rowNotes.map((note) => (
              <div key={note.id} className="diff-inline-note">
                <span className="diff-inline-note-ref mono">
                  L{note.line} [{note.side === 'left' ? '旧' : '新'}]
                </span>
                <span className="diff-inline-note-text">{note.comment}</span>
                {onRemoveNote && (
                  <button
                    type="button"
                    className="diff-inline-note-del"
                    aria-label="删除批注"
                    onClick={() => onRemoveNote(note.id)}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {editingHere && draft && (
              <div className="diff-note-editor">
                <span className="diff-inline-note-ref mono">
                  L{draft.line} [{draft.side === 'left' ? '旧' : '新'}]
                </span>
                <input
                  autoFocus
                  placeholder="输入批注，Enter 添加，Esc 取消"
                  value={draft.text}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      submitDraft()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setDraft(null)
                    }
                  }}
                />
                <button className="btn btn-small btn-primary" type="button" disabled={!draft.text.trim()} onClick={submitDraft}>
                  添加
                </button>
                <button className="btn btn-small btn-ghost" type="button" onClick={() => setDraft(null)}>
                  取消
                </button>
              </div>
            )}
          </div>
        )
      })}
      {parsed.truncated && <div className="diff-meta">后面的差异已省略</div>}
    </div>
  )
}
