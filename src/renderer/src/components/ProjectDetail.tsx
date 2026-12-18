import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { StatusMap } from '../../../shared/ipc'
import type { OpenerKind, Prefs, Project, TapdItem } from '../../../shared/types'
import { isCompanyApifoxUrl } from '../../../shared/apifoxWeb'
import { multicaProjectPage } from '../../../shared/multicaWeb'
import { api, unwrap } from '../api'
import { openInteractiveShell } from '../openShell'
import { TYPE_LABELS } from '../format'
import { openWith, qk, useMulticaWebProjects, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { CollapsibleCard } from './CollapsibleCard'
import { ReleaseCard } from './ReleaseCard'
import { RepoAgentCard } from './RepoAgentCard'
import { CnbCard } from './CnbCard'
import { UaCard } from './UaCard'
import { ScriptList } from './ScriptList'
import { ProjectGitCard } from './ProjectGitCard'
import { IconTerminal } from './Icons'

const OPENER_LABELS: Record<OpenerKind, string> = {
  cursor: 'Cursor IDE',
  terminal: '外部终端',
  explorer: '资源管理器',
  wechat: '微信开发者工具'
}

async function openRemote(projectId: string) {
  try {
    const url = await unwrap(api.git.remoteWeb(projectId))
    if (!url) {
      toast.error(new Error('这个仓库没有可打开的远程地址'), '打开失败')
      return
    }
    await unwrap(api.app.openExternal(url))
  } catch (e) {
    toast.error(e, '打开失败')
  }
}

interface Props {
  project: Project
  status?: StatusMap
  prefs?: Prefs
  tasks?: TapdItem[]
}

export function ProjectDetail({ project, status, prefs, tasks }: Props) {
  const savePrefs = useSavePrefs()
  const qc = useQueryClient()
  const clearProject = useUi((s) => s.clearProject)
  const openEditor = useUi((s) => s.openProjectEditor)
  const repoPrefs = prefs?.repos[project.id] ?? {}
  const r = status?.[project.id]
  const openers: OpenerKind[] =
    project.type === 'miniapp' ? ['cursor', 'terminal', 'explorer', 'wechat'] : ['cursor', 'terminal', 'explorer']

  return (
    <div className="page">
      <div className="page-header">
        <h1>{project.name}</h1>
        <span className="badge">{TYPE_LABELS[project.type]}</span>
        <button
          className={`icon-btn star${repoPrefs.pinned ? ' on' : ''}`}
          title={repoPrefs.pinned ? '取消置顶' : '置顶'}
          onClick={() => savePrefs.mutate({ repos: { [project.id]: { pinned: !repoPrefs.pinned } } })}
        >
          {repoPrefs.pinned ? '★' : '☆'}
        </button>
        <div className="header-actions">
          <button className="btn btn-small btn-ghost" type="button" onClick={() => clearProject()}>
            关闭
          </button>
          <button className="btn btn-small" type="button" onClick={() => openEditor({ mode: 'edit', id: project.id })}>
            编辑
          </button>
          <button
            className="btn btn-small btn-danger-ghost"
            type="button"
            onClick={() => {
              if (!window.confirm(`移除「${project.name}」？\n只从 项目.md 删除这一行，代码和笔记都保留。`)) return
              void unwrap(api.project.remove(project.id))
                .then(async () => {
                  await qc.invalidateQueries({ queryKey: qk.registry })
                  clearProject()
                  toast.success('已移除')
                })
                .catch((e) => toast.error(e, '移除失败'))
            }}
          >
            移除
          </button>
        </div>
      </div>
      <div className="repo-path mono">{project.repoPath}</div>
      {project.note && <div className="hint">{project.note}</div>}

      {!project.available ? (
        <div className="card error-text">项目不可用：{project.unavailableReason}</div>
      ) : (
        <>
          <ProjectShortcuts project={project} prefs={prefs} tasks={tasks} openers={openers} />

          <div className="project-detail-grid">
            <div className="project-detail-main">
              <ProjectGitCard project={project} repoStatus={r} />

              {project.type === 'miniapp' && (
                <CollapsibleCard storageKey="release" title="小程序发版">
                  <ReleaseCard key={project.id} project={project} prefs={prefs} />
                </CollapsibleCard>
              )}

              <CollapsibleCard storageKey="scripts" title="脚本">
                <ScriptList projectId={project.id} prefs={prefs} />
              </CollapsibleCard>
            </div>

            <div className="project-detail-side">
              <CnbCard projectId={project.id} branch={r?.ok ? r.data.branch : null} />

              <RepoAgentCard project={project} />

              <UaCard
                projectId={project.id}
                available={project.available}
                headCommit={r?.ok ? (r.data.lastCommit?.hash ?? null) : null}
              />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function ProjectShortcuts({ project, prefs, tasks, openers }: Props & { openers: OpenerKind[] }) {
  const save = useSavePrefs()
  const webUrl = prefs?.multica?.webUrl
  const multica = useMulticaWebProjects(webUrl)
  const matchedProjects = multica.data?.projects.filter((item) => item.repoId === project.id) ?? []
  const repoPrefs = prefs?.repos[project.id]
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const [openingTerminal, setOpeningTerminal] = useState(false)
  const [lookupBusy, setLookupBusy] = useState(false)
  const tapd = tasks?.filter((item) => {
    const mapped = item.iterationId ? prefs?.tapd?.iterationRepos?.[item.iterationId] : prefs?.tapd?.itemRepos?.[item.key]
    return mapped === project.id
  }) ?? []

  const refreshLookup = async () => {
    setLookupBusy(true)
    try {
      const result = await unwrap(api.project.lookup(project.id))
      toast.success(`已更新检索：页面 ${result.pages}，接口 ${result.apis}`, result.path)
    } catch (error) {
      toast.error(error, '更新检索失败')
    }
    setLookupBusy(false)
  }

  return (
    <section className="card project-shortcuts">
      <h2>常用入口</h2>
      <div className="button-row project-shortcut-actions">
        <button className="btn btn-primary" type="button" disabled={openingTerminal} onClick={() => {
          setOpeningTerminal(true)
          void openInteractiveShell(project.id).finally(() => setOpeningTerminal(false))
        }}><IconTerminal size={14} /> 工作台终端</button>
        {openers.map((opener) => (
          <button key={opener} className="btn" type="button" onClick={() => openWith(project.id, opener)}>
            {OPENER_LABELS[opener]}
          </button>
        ))}
        <button className="btn" type="button" onClick={() => void openRemote(project.id)}>远程仓库</button>
        {matchedProjects.map((item) => (
          <button key={item.id} className="btn" type="button" onClick={() =>
            useUi.getState().openMultica(multicaProjectPage(webUrl, item.id, multica.data?.slug))
          }>Multica · {item.title}</button>
        ))}
        {repoPrefs?.apifoxUrl && isCompanyApifoxUrl(repoPrefs.apifoxUrl) && (
          <button className="btn" type="button" onClick={() => useUi.getState().openApifox(repoPrefs.apifoxUrl)}>接口文档</button>
        )}
        <button
          className="btn"
          type="button"
          disabled={lookupBusy}
          title="扫描页面和接口，写入项目笔记里的检索.md"
          onClick={() => void refreshLookup()}
        >
          {lookupBusy ? '扫描中…' : '更新检索'}
        </button>
      </div>
      {tapd.length > 0 && (
        <details>
          <summary>TAPD · {tapd.length} 条关联任务</summary>
          <div className="shortcut-task-links">
            {tapd.map((item) => (
              <button key={item.key} type="button" className="attention-row" onClick={() => {
                useUi.getState().openWorkspace('tasks')
                useUi.getState().setTaskKey(item.key)
              }}><span className="ellipsis" title={item.title}>{item.title}</span></button>
            ))}
          </div>
        </details>
      )}
      {!!repoPrefs?.favoriteScripts?.length && <ScriptList projectId={project.id} prefs={prefs} favoritesOnly />}
      <div className="project-shortcut-config">
        {linkDraft === null ? (
          <button className="btn btn-small btn-ghost" type="button" onClick={() => setLinkDraft(repoPrefs?.apifoxUrl ?? '')}>
            {repoPrefs?.apifoxUrl ? '编辑接口入口' : '添加接口入口'}
          </button>
        ) : (
          <form className="inline-form wrap" onSubmit={(event) => {
            event.preventDefault()
            const value = linkDraft.trim()
            if (value && !isCompanyApifoxUrl(value)) {
              toast.failure('请输入公司 Apifox 网页地址')
              return
            }
            save.mutate({ repos: { [project.id]: { apifoxUrl: value } } }, { onSuccess: () => setLinkDraft(null) })
          }}>
            <input aria-label="项目 Apifox 地址" placeholder="公司 Apifox 网页地址，留空移除" value={linkDraft} onChange={(event) => setLinkDraft(event.target.value)} />
            <button className="btn btn-small" type="submit" disabled={save.isPending}>保存入口</button>
            <button className="btn btn-small btn-ghost" type="button" disabled={save.isPending} onClick={() => setLinkDraft(null)}>取消</button>
          </form>
        )}
        <label className="inline-field">
          双击打开
          <select
            value={repoPrefs?.defaultOpener ?? 'cursor'}
            onChange={(e) =>
              save.mutate({ repos: { [project.id]: { defaultOpener: e.target.value as OpenerKind } } })
            }
          >
            {openers.map((o) => (
              <option key={o} value={o}>
                {OPENER_LABELS[o]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {project.type === 'miniapp' && (
        <label className="inline-field wide">
          小程序根目录
          <input
            className="mono"
            placeholder="相对当前项目目录，如 apps/Travel/dist；留空则自动查找"
            defaultValue={repoPrefs?.miniprogramRoot ?? ''}
            key={project.id}
            onBlur={(e) => {
              const value = e.target.value.trim() || undefined
              if (value !== repoPrefs?.miniprogramRoot) {
                save.mutate({ repos: { [project.id]: { miniprogramRoot: value } } })
              }
            }}
          />
        </label>
      )}
    </section>
  )
}
