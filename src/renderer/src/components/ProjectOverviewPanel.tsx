import { useState } from 'react'
import type { StatusMap } from '../../../shared/ipc'
import type { OpenerKind, Prefs, Project } from '../../../shared/types'
import { isCompanyApifoxUrl } from '../../../shared/apifoxWeb'
import { multicaProjectPage } from '../../../shared/multicaWeb'
import { api, unwrap } from '../api'
import { TYPE_LABELS } from '../format'
import { openInteractiveShell } from '../openShell'
import { openRemote, openWith, useMulticaWebProjects, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { useUi } from '../stores/ui'
import { CollapsibleCard } from './CollapsibleCard'
import { CnbCard } from './CnbCard'
import { IconSettings, IconTerminal } from './Icons'
import { ReleaseCard } from './ReleaseCard'
import { RepoAgentCard } from './RepoAgentCard'
import { RepoTapdCard } from './RepoTapdCard'
import { ScriptList } from './ScriptList'

const OPENER_SHORT: Record<OpenerKind, string> = {
  cursor: 'Cursor',
  terminal: '外部终端',
  explorer: '目录',
  wechat: '微信工具'
}

interface Props {
  project: Project
  repoStatus?: StatusMap[string]
  prefs?: Prefs
}

export function ProjectOverviewPanel({ project, repoStatus, prefs }: Props) {
  const savePrefs = useSavePrefs()
  const webUrl = prefs?.multica?.webUrl
  const multica = useMulticaWebProjects(webUrl)
  const matchedProjects = multica.data?.projects.filter((item) => item.repoId === project.id) ?? []
  const repoPrefs = prefs?.repos[project.id] ?? {}
  const [openingTerminal, setOpeningTerminal] = useState(false)
  const [lookupBusy, setLookupBusy] = useState(false)

  const openers: OpenerKind[] =
    project.type === 'miniapp' ? ['cursor', 'explorer', 'wechat'] : ['cursor', 'explorer']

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
    <div className="insp-ov">
      <div className="insp-ov-head">
        <span className="insp-ov-title ellipsis" title={project.repoPath}>{project.name}</span>
        <span className="badge">{TYPE_LABELS[project.type]}</span>
        <button
          className={`icon-btn star${repoPrefs.pinned ? ' on' : ''}`}
          type="button"
          title={repoPrefs.pinned ? '取消置顶' : '置顶'}
          onClick={() => savePrefs.mutate({ repos: { [project.id]: { pinned: !repoPrefs.pinned } } })}
        >
          {repoPrefs.pinned ? '★' : '☆'}
        </button>
        <button
          className="icon-btn"
          type="button"
          title="仓库配置（设置 → 仓库）"
          aria-label="仓库配置"
          onClick={() => useUi.getState().openSettings({ group: 'repos', elementId: `repo-cfg-${project.id}` })}
        >
          <IconSettings size={14} />
        </button>
      </div>

      {!project.available ? (
        <div className="card error-text">项目不可用：{project.unavailableReason}</div>
      ) : (
        <>
          <section className="insp-ov-card">
            <div className="insp-ov-card-title">常用入口</div>
            <div className="insp-actions-grid">
              <button
                className="insp-act-btn primary"
                type="button"
                disabled={openingTerminal}
                onClick={() => {
                  setOpeningTerminal(true)
                  void openInteractiveShell(project.id).finally(() => setOpeningTerminal(false))
                }}
              >
                <IconTerminal size={13} />
                <span>终端</span>
              </button>
              {openers.map((opener) => (
                <button key={opener} className="insp-act-btn" type="button" onClick={() => openWith(project.id, opener)}>
                  <span>{OPENER_SHORT[opener]}</span>
                </button>
              ))}
              <button className="insp-act-btn" type="button" onClick={() => void openRemote(project.id)}>
                <span>远程 ↗</span>
              </button>
              {matchedProjects.slice(0, 1).map((item) => (
                <button
                  key={item.id}
                  className="insp-act-btn"
                  type="button"
                  title={`Multica · ${item.title}`}
                  onClick={() => useUi.getState().openMultica(multicaProjectPage(webUrl, item.id, multica.data?.slug))}
                >
                  <span>Multica</span>
                </button>
              ))}
              {repoPrefs.apifoxUrl && isCompanyApifoxUrl(repoPrefs.apifoxUrl) && (
                <button className="insp-act-btn" type="button" onClick={() => useUi.getState().openApifox(repoPrefs.apifoxUrl)}>
                  <span>接口</span>
                </button>
              )}
              <button
                className="insp-act-btn"
                type="button"
                disabled={lookupBusy}
                title="扫描页面和接口，写入检索.md"
                onClick={() => void refreshLookup()}
              >
                <span>{lookupBusy ? '扫描…' : '检索'}</span>
              </button>
            </div>
          </section>

          <CollapsibleCard storageKey="insp-scripts" title="脚本">
            <ScriptList projectId={project.id} prefs={prefs} />
          </CollapsibleCard>

          {project.type === 'miniapp' && (
            <CollapsibleCard storageKey="insp-release" title="小程序发版">
              <ReleaseCard key={project.id} project={project} prefs={prefs} />
            </CollapsibleCard>
          )}

          <RepoTapdCard project={project} prefs={prefs} />
          <RepoAgentCard project={project} />
          <CnbCard projectId={project.id} branch={repoStatus?.ok ? repoStatus.data.branch : null} />
        </>
      )}
    </div>
  )
}