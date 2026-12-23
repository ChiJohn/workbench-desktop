import { useState } from 'react'
import { isCompanyApifoxUrl } from '../../../shared/apifoxWeb'
import type { OpenerKind, Prefs, Project } from '../../../shared/types'
import { TYPE_LABELS } from '../format'
import { useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { ProjectWorktreeManager } from './ProjectWorktreeManager'

const OPENER_OPTIONS: { value: OpenerKind; label: string }[] = [
  { value: 'cursor', label: 'Cursor IDE' },
  { value: 'terminal', label: '外部终端' },
  { value: 'explorer', label: '资源管理器' },
  { value: 'wechat', label: '微信开发者工具' }
]

interface Props {
  projects: Project[]
  prefs?: Prefs
}

export function ReposSettings({ projects, prefs }: Props) {
  const save = useSavePrefs()
  const openProjectEditor = useUi((s) => s.openProjectEditor)
  const [expandedWt, setExpandedWt] = useState<Set<string>>(new Set())

  const toggleWt = (id: string) => {
    setExpandedWt((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div id="settings-repos-list" className="repos-settings">
      <div className="repos-settings-head">
        <span className="hint tnum">共 {projects.length} 个仓库</span>
        <span className="spacer" />
        <button type="button" className="btn btn-primary btn-small" onClick={() => openProjectEditor({ mode: 'add' })}>
          ＋ 新增项目
        </button>
      </div>

      {projects.length === 0 ? (
        <section className="card">
          <p className="hint">还没有配置任何仓库，点右上角「新增项目」开始。</p>
        </section>
      ) : (
        projects.map((p) => {
          const rp = prefs?.repos[p.id]
          const wtOpen = expandedWt.has(p.id)
          return (
            <section key={p.id} id={`repo-cfg-${p.id}`} className="card form repo-cfg-card">
              <div className="repo-cfg-head">
                <span className={`dot${p.available ? ' ok' : ''}`} aria-hidden="true" />
                <h2 className="repo-cfg-title">{p.name}</h2>
                {p.type && <span className="pill">{TYPE_LABELS[p.type] ?? p.type}</span>}
                <span className="spacer" />
                <button type="button" className="btn btn-small btn-ghost" onClick={() => toggleWt(p.id)}>
                  {wtOpen ? '▾ 收起 Worktree' : '▸ Worktree 管理'}
                </button>
                <button type="button" className="btn btn-small" onClick={() => openProjectEditor({ mode: 'edit', id: p.id })}>
                  编辑 / 移除
                </button>
              </div>
              <div className="hint mono repo-cfg-path" title={p.repoPath}>
                {p.repoPath}
              </div>

              <div className="repo-cfg-grid">
                <label>
                  <span>默认打开方式</span>
                  <select
                    value={rp?.defaultOpener ?? 'cursor'}
                    onChange={(e) => save.mutate({ repos: { [p.id]: { defaultOpener: e.target.value as OpenerKind } } })}
                  >
                    {OPENER_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Apifox 地址</span>
                  <input
                    className="mono"
                    defaultValue={rp?.apifoxUrl ?? ''}
                    key={`apifox:${p.id}:${rp?.apifoxUrl ?? ''}`}
                    placeholder="https://…"
                    onBlur={(e) => {
                      const val = e.target.value.trim()
                      if (!val) {
                        if (rp?.apifoxUrl) save.mutate({ repos: { [p.id]: { apifoxUrl: undefined } } })
                        return
                      }
                      if (!isCompanyApifoxUrl(val)) {
                        toast.error('仅支持公司域名或 Apifox 链接')
                        return
                      }
                      if (val !== rp?.apifoxUrl) {
                        save.mutate({ repos: { [p.id]: { apifoxUrl: val } } })
                      }
                    }}
                  />
                </label>

                <label>
                  <span>小程序目录 (miniprogramRoot)</span>
                  <input
                    className="mono"
                    defaultValue={rp?.miniprogramRoot ?? ''}
                    key={`mp:${p.id}:${rp?.miniprogramRoot ?? ''}`}
                    placeholder="例如 apps/easyGoods/dist"
                    onBlur={(e) => {
                      const val = e.target.value.trim()
                      if (val !== (rp?.miniprogramRoot ?? '')) {
                        save.mutate({ repos: { [p.id]: { miniprogramRoot: val || undefined } } })
                      }
                    }}
                  />
                </label>
              </div>

              {wtOpen && (
                <div className="repo-cfg-wt">
                  <ProjectWorktreeManager project={p} />
                </div>
              )}
            </section>
          )
        })
      )}
    </div>
  )
}