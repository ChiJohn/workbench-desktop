import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { MulticaPrefs, MulticaProject, Project } from '../../../shared/types'
import { api, unwrap } from '../api'
import { refreshMultica, useMulticaOverview, useSavePrefs } from '../queries'
import { toast } from '../stores/toast'
import { RepoSelect } from './TasksPage'

const MATCH_LABELS: Record<NonNullable<MulticaProject['matchedBy']>, string> = {
  manual: '手工',
  path: '按路径',
  name: '按名称'
}

function directoryModeValue(modes: Record<string, string> | undefined, projectId: string): string {
  const mode = modes?.[projectId]
  return mode === 'worktree' || mode === 'in_place' ? mode : ''
}

export function MulticaSettings({ prefs, projects }: { prefs: MulticaPrefs; projects: Project[] }) {
  const qc = useQueryClient()
  const overview = useMulticaOverview()
  const save = useSavePrefs()
  const [cliPath, setCliPath] = useState(prefs.cliPath ?? '')
  const [profile, setProfile] = useState(prefs.profile ?? '')
  const [webUrl, setWebUrl] = useState(prefs.webUrl ?? '')
  const [syncing, setSyncing] = useState(false)

  const patch = (p: MulticaPrefs) => save.mutate({ multica: p }, { onSuccess: () => refreshMultica(qc, true) })
  const data = overview.data
  const syncProjects = async () => {
    setSyncing(true)
    try {
      const result = await unwrap(api.multica.syncProjects())
      await refreshMultica(qc, true)
      const unavailable = result.unavailable > 0 ? `，跳过 ${result.unavailable} 个未在本机的仓库` : ''
      const directories =
        result.directories.added + result.directories.updated > 0
          ? `，本地目录新增 ${result.directories.added} 个、更新 ${result.directories.updated} 个`
          : ''
      toast.success(`新建 ${result.created.length} 个，补上路径 ${result.updated.length} 个，已对应 ${result.unchanged} 个${directories}${unavailable}`)
      if (result.directories.skipped) toast.failure('本地目录没有挂上', result.directories.skipped)
      if (result.failed.length > 0) {
        toast.failure(
          `${result.failed.length} 个没有同步`,
          result.failed.map((item) => `${item.title}：${item.message}`).join('\n')
        )
      }
    } catch (e) {
      toast.error(e, '同步项目失败')
    }
    setSyncing(false)
  }

  return (
    <section className="card form">
      <h2>multica</h2>
      <p>
        连接：
        {overview.isPending ? (
          <span className="muted">检测中…</span>
        ) : data ? (
          <span>
            已连接 {data.workspace.name}
            <span className="muted">
              （{data.agents.length} 个智能体，{data.projects.length} 个项目）
            </span>
          </span>
        ) : (
          <span className="error-text">{overview.error?.message}</span>
        )}
      </p>
      {data && (
        <label>
          <span>工作区</span>
          <select value={data.workspace.id} disabled={save.isPending} onChange={(e) => patch({ workspaceId: e.target.value })}>
            {data.workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>网页地址</span>
        <input
          className="mono"
          placeholder="http://localhost:3000"
          value={webUrl}
          onChange={(e) => setWebUrl(e.target.value)}
          onBlur={() => webUrl.trim() !== (prefs.webUrl ?? '') && patch({ webUrl: webUrl.trim() || undefined })}
        />
        <small>内嵌面板和「在 multica 打开」使用这个地址。默认本地 Docker；填 https://multica.ai/jinbi/issues 则走云端。问题链接会保留原来的路径。面板里也可以临时打开云端。</small>
      </label>
      <label>
        <span>CLI 路径（可选）</span>
        <input
          className="mono"
          placeholder="留空则用桌面端自带的 multica.exe，其次 PATH"
          value={cliPath}
          onChange={(e) => setCliPath(e.target.value)}
          onBlur={() => cliPath.trim() !== (prefs.cliPath ?? '') && patch({ cliPath: cliPath.trim() || undefined })}
        />
      </label>
      <label>
        <span>profile（可选）</span>
        <input
          className="mono"
          placeholder="留空则用桌面端的 desktop-* profile"
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
          onBlur={() => profile.trim() !== (prefs.profile ?? '') && patch({ profile: profile.trim() || undefined })}
        />
        <small>复用桌面端的登录信息，令牌不经过工作台</small>
      </label>

      <label id="settings-multica-mode">
        <span>本地目录执行</span>
        <select
          value={prefs.localDirectoryMode === 'worktree' ? 'worktree' : 'in_place'}
          disabled={save.isPending}
          onChange={(e) => patch({ localDirectoryMode: e.target.value === 'worktree' ? 'worktree' : 'in_place' })}
        >
          <option value="in_place">直接在仓库目录里跑</option>
          <option value="worktree">每个任务单独开 worktree</option>
        </select>
        <small>没单独设置的项目用这个。默认直接在目录里跑，同一时间一个任务。</small>
      </label>

      <div className="button-row">
        <button className="btn" type="button" disabled={syncing || overview.isPending} onClick={() => void syncProjects()}>
          {syncing ? '正在同步…' : '同步项目'}
        </button>
      </div>
      <small className="hint">
        把工作台里可用的仓库同步到当前 CLI 连接的工作区：没有对应项目就按 vault 目录名新建，描述里写上仓库路径，并把仓库主目录挂到在线的本机守护进程。本地 Docker 要把上面的 profile 设为 local。
      </small>

      <h3 id="settings-multica-projects" tabIndex={-1}>项目对应</h3>
      {data && data.projects.length > 0 ? (
        <>
          <table className="table compact">
            <thead>
              <tr>
                <th>multica 项目</th>
                <th>仓库</th>
                <th>执行</th>
                <th>方式</th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => (
                <tr key={p.id}>
                  <td>{p.title}</td>
                  <td>
                    <RepoSelect value={p.repoId ?? undefined} projects={projects} onChange={(id) => patch({ projectMap: { [p.id]: id } })} />
                  </td>
                  <td>
                    <select
                      className="directory-mode"
                      value={directoryModeValue(prefs.localDirectoryModes, p.id)}
                      disabled={save.isPending}
                      onChange={(e) => patch({ localDirectoryModes: { [p.id]: e.target.value } })}
                    >
                      <option value="">跟随默认</option>
                      <option value="in_place">直接在目录里跑</option>
                      <option value="worktree">单独 worktree</option>
                    </select>
                  </td>
                  <td className="muted">{p.matchedBy ? MATCH_LABELS[p.matchedBy] : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small className="hint">自动对应：项目描述里的仓库目录，其次项目名等于 vault 项目目录名；手工选择优先，选「未关联仓库」恢复自动。执行选「跟随默认」就用上面的本地目录执行，改完要点同步项目才会写到 Multica。</small>
        </>
      ) : <p className="hint">加载或同步 Multica 项目后，可在这里单独配置执行模式。</p>}
    </section>
  )
}
