import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ProjectFileEntry, ProjectFilePreview, WorktreeChange } from '../../../shared/types'
import { api, unwrap } from '../api'
import { insertIntoTerminal } from '../sendToTerminal'
import { toast } from '../stores/toast'

interface Props {
  projectId: string
  active: boolean
  changes?: WorktreeChange[]
  onViewHistory(relPath: string): void
}

export function formatSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function statusBadge(code?: string): string {
  if (!code) return ''
  if (code === '??') return '?'
  if (code.includes('A')) return 'A'
  if (code.includes('D')) return 'D'
  if (code.includes('R')) return 'R'
  if (code.includes('M')) return 'M'
  return code.trim().slice(0, 1)
}

export function quoteForTerminal(path: string): string {
  return /\s/.test(path) ? `"${path}"` : path
}

/** 轻量只读 Markdown 预览（无第三方依赖、无 HTML 注入）。 */
export function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.split('\n')
  const blocks: ReactNode[] = []
  let i = 0

  const renderInline = (line: string, keyPrefix: string): ReactNode[] => {
    const parts: ReactNode[] = []
    const regex = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g
    let last = 0
    let match: RegExpExecArray | null
    let idx = 0
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) parts.push(line.slice(last, match.index))
      const token = match[0]
      if (token.startsWith('`')) {
        parts.push(<code key={`${keyPrefix}-${idx++}`} className="mono">{token.slice(1, -1)}</code>)
      } else if (token.startsWith('**')) {
        parts.push(<strong key={`${keyPrefix}-${idx++}`}>{token.slice(2, -2)}</strong>)
      } else {
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
        if (link && /^https?:\/\//i.test(link[2])) {
          parts.push(
            <a
              key={`${keyPrefix}-${idx++}`}
              href={link[2]}
              onClick={(e) => {
                e.preventDefault()
                void api.app.openExternal(link[2])
              }}
            >
              {link[1]}
            </a>
          )
        } else {
          parts.push(token)
        }
      }
      last = regex.lastIndex
    }
    if (last < line.length) parts.push(line.slice(last))
    return parts
  }

  while (i < lines.length) {
    const line = lines[i]
    if (line.startsWith('```')) {
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      i++
      blocks.push(<pre key={`pre-${i}`} className="file-md-pre mono"><code>{codeLines.join('\n')}</code></pre>)
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      blocks.push(
        <div key={`h-${i}`} className={`file-md-h file-md-h${Math.min(level, 3)}`}>
          {renderInline(heading[2], `h-${i}`)}
        </div>
      )
      i++
      continue
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''))
        i++
      }
      blocks.push(
        <ul key={`ul-${i}`} className="file-md-list">
          {items.map((item, k) => <li key={k}>{renderInline(item, `li-${i}-${k}`)}</li>)}
        </ul>
      )
      continue
    }
    if (line.startsWith('> ')) {
      blocks.push(<blockquote key={`q-${i}`} className="file-md-quote">{renderInline(line.slice(2), `q-${i}`)}</blockquote>)
      i++
      continue
    }
    if (!line.trim()) {
      i++
      continue
    }
    blocks.push(<p key={`p-${i}`} className="file-md-p">{renderInline(line, `p-${i}`)}</p>)
    i++
  }

  return <div className="file-md">{blocks}</div>
}

export function ProjectFilesPanel({ projectId, active, changes, onViewHistory }: Props) {
  const [showIgnored, setShowIgnored] = useState(false)
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [children, setChildren] = useState<Record<string, ProjectFileEntry[]>>({})
  const [truncatedDirs, setTruncatedDirs] = useState<Set<string>>(() => new Set())
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const [mdMode, setMdMode] = useState<'preview' | 'raw'>('preview')
  const [dirVersion, setDirVersion] = useState(0)

  const rootQuery = useQuery({
    queryKey: ['projectFiles', projectId, '', showIgnored, dirVersion],
    queryFn: () => unwrap(api.files.list(projectId, '', showIgnored)),
    enabled: active,
    retry: false
  })

  const previewQuery = useQuery({
    queryKey: ['projectFilePreview', projectId, selected ?? '', dirVersion],
    queryFn: () => unwrap(api.files.read(projectId, selected as string)),
    enabled: active && Boolean(selected),
    retry: false
  })

  useEffect(() => {
    setExpanded(new Set())
    setChildren({})
    setTruncatedDirs(new Set())
    setSelected(null)
  }, [projectId, showIgnored])

  const changeByPath = useMemo(() => {
    const map = new Map<string, string>()
    const dirDirty = new Set<string>()
    for (const item of changes ?? []) {
      map.set(item.path, item.code)
      const parts = item.path.split('/')
      for (let i = 1; i < parts.length; i++) {
        dirDirty.add(parts.slice(0, i).join('/'))
      }
    }
    return { map, dirDirty }
  }, [changes])

  const refreshTree = () => {
    setChildren({})
    setExpanded(new Set())
    setTruncatedDirs(new Set())
    setDirVersion((v) => v + 1)
  }

  const toggleDir = async (dirPath: string) => {
    if (expanded.has(dirPath)) {
      const next = new Set(expanded)
      next.delete(dirPath)
      setExpanded(next)
      return
    }
    const next = new Set(expanded)
    next.add(dirPath)
    setExpanded(next)
    if (children[dirPath]) return

    setLoadingDirs((prev) => new Set(prev).add(dirPath))
    try {
      const res = await unwrap(api.files.list(projectId, dirPath, showIgnored))
      setChildren((prev) => ({ ...prev, [dirPath]: res.entries }))
      if (res.truncated) {
        setTruncatedDirs((prev) => new Set(prev).add(dirPath))
      }
    } catch (error) {
      toast.error(error, '读取目录失败')
      setExpanded((prev) => {
        const rolled = new Set(prev)
        rolled.delete(dirPath)
        return rolled
      })
    } finally {
      setLoadingDirs((prev) => {
        const done = new Set(prev)
        done.delete(dirPath)
        return done
      })
    }
  }

  const term = filter.trim().toLowerCase()

  const copyRelative = async (rel: string) => {
    try {
      await navigator.clipboard.writeText(rel)
      toast.success('已复制相对路径', rel)
    } catch (error) {
      toast.error(error, '复制失败')
    }
  }

  const copyAbsolute = async (rel: string) => {
    try {
      const abs = await unwrap(api.files.resolve(projectId, rel))
      await navigator.clipboard.writeText(abs)
      toast.success('已复制绝对路径', abs)
    } catch (error) {
      toast.error(error, '复制失败')
    }
  }

  const renderNodes = (entries: ProjectFileEntry[], depth: number): ReactNode[] => {
    const nodes: ReactNode[] = []
    for (const entry of entries) {
      const isDir = entry.kind === 'dir'
      const isOpen = isDir && expanded.has(entry.path)
      const subEntries = isDir ? children[entry.path] : undefined
      const matchesSelf = !term || entry.name.toLowerCase().includes(term) || entry.path.toLowerCase().includes(term)
      const childNodes = isOpen && subEntries ? renderNodes(subEntries, depth + 1) : []
      if (term && !matchesSelf && childNodes.length === 0) continue

      const gitCode = !isDir ? changeByPath.map.get(entry.path) : undefined
      const badge = statusBadge(gitCode)
      const hasDirtyChild = isDir && changeByPath.dirDirty.has(entry.path)
      const isSelected = !isDir && selected === entry.path

      nodes.push(
        <div key={entry.path}>
          <button
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', quoteForTerminal(entry.path))
              e.dataTransfer.effectAllowed = 'copy'
            }}
            className={`file-tree-row${isSelected ? ' selected' : ''}${entry.ignored ? ' ignored' : ''}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            title={`${entry.path}（可拖入终端）`}
            onClick={() => (isDir ? void toggleDir(entry.path) : setSelected(entry.path))}
          >
            <span className="file-tree-arrow muted">{isDir ? (isOpen ? '▾' : '▸') : ''}</span>
            <span className="file-tree-name ellipsis">{entry.name}</span>
            {badge && <span className={`file-git-badge badge-${badge === '?' ? 'u' : badge.toLowerCase()}`}>{badge}</span>}
            {hasDirtyChild && !badge && <span className="file-git-dot" aria-label="包含改动" />}
          </button>
          {isOpen && loadingDirs.has(entry.path) && (
            <div className="file-tree-note hint" style={{ paddingLeft: `${22 + depth * 14}px` }}>加载中…</div>
          )}
          {childNodes}
          {isOpen && truncatedDirs.has(entry.path) && (
            <div className="file-tree-note hint" style={{ paddingLeft: `${22 + depth * 14}px` }}>条目过多，已截断前 500 项</div>
          )}
        </div>
      )
    }
    return nodes
  }

  const renderPreview = (preview: ProjectFilePreview) => {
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
        <>
          <SimpleMarkdown text={preview.text} />
          {preview.truncated && <p className="hint file-preview-trunc">文件超过 200KB，仅展示前 200KB。</p>}
        </>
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
    <div className="project-files">
      <div className="project-files-bar">
        <input
          type="search"
          aria-label="筛选已展开的文件"
          placeholder="筛选已展开的文件…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <label className="checkbox file-ignored-toggle">
          <input
            type="checkbox"
            checked={showIgnored}
            onChange={(e) => setShowIgnored(e.target.checked)}
          />
          显示忽略目录
        </label>
        <button type="button" className="btn btn-small btn-ghost" onClick={refreshTree}>
          刷新树
        </button>
      </div>

      <div className="project-files-split">
        <div className="file-tree" role="tree" aria-label="项目文件">
          {rootQuery.isPending && <p className="hint file-tree-note">读取目录…</p>}
          {rootQuery.isError && <p className="error-text file-tree-note">{rootQuery.error.message}</p>}
          {rootQuery.data && renderNodes(rootQuery.data.entries, 0)}
          {rootQuery.data?.truncated && <div className="file-tree-note hint">根目录条目过多，已截断前 500 项</div>}
        </div>

        <div className="file-preview">
          {!selected ? (
            <div className="file-preview-empty muted">
              点击左侧文件只读预览，或将任意文件/目录拖入终端。
            </div>
          ) : (
            <>
              <div className="file-preview-head">
                <span className="mono ellipsis file-preview-path" title={selected}>{selected}</span>
                {previewQuery.data && <span className="hint tnum">{formatSize(previewQuery.data.size)}</span>}
                {previewQuery.data?.kind === 'text' && previewQuery.data.isMarkdown && (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={() => setMdMode((m) => (m === 'preview' ? 'raw' : 'preview'))}
                  >
                    {mdMode === 'preview' ? '原文' : '预览'}
                  </button>
                )}
              </div>
              <div className="file-preview-actions">
                <button
                  type="button"
                  className="btn btn-small btn-primary"
                  onClick={() => void insertIntoTerminal(quoteForTerminal(selected), selected)}
                >
                  填入终端
                </button>
                <button type="button" className="btn btn-small" onClick={() => void copyRelative(selected)}>
                  复制相对路径
                </button>
                <button type="button" className="btn btn-small" onClick={() => void copyAbsolute(selected)}>
                  复制绝对路径
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => void unwrap(api.files.openInCursor(projectId, selected)).catch((e) => toast.error(e, '无法用 Cursor 打开'))}
                >
                  Cursor 打开
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => void unwrap(api.files.reveal(projectId, selected)).catch((e) => toast.error(e, '无法定位文件'))}
                >
                  资源管理器
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => onViewHistory(selected)}
                >
                  文件历史
                </button>
              </div>
              <div className="file-preview-body">
                {previewQuery.isPending && <p className="hint file-tree-note">读取文件…</p>}
                {previewQuery.isError && <p className="error-text file-tree-note">{previewQuery.error.message}</p>}
                {previewQuery.data && renderPreview(previewQuery.data)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
