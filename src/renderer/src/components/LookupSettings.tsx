import type { LookupPrefs } from '../../../shared/types'
import { DEFAULT_LOOKUP_TIME } from '../../../shared/lookup'
import { useSavePrefs } from '../queries'

export function LookupSettings({ prefs }: { prefs: LookupPrefs }) {
  const save = useSavePrefs()
  const enabled = prefs.enabled !== false
  const patch = (next: LookupPrefs) => save.mutate({ lookup: next })

  return (
    <section className="card form">
      <h2>检索</h2>
      <label className="checkbox-row">
        <input type="checkbox" checked={enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        工作日到点自动更新各项目的检索
      </label>
      <div className="reminder-times">
        <label>
          <span>更新时间</span>
          <input type="time" disabled={!enabled || save.isPending} value={prefs.time || DEFAULT_LOOKUP_TIME} onChange={(e) => e.target.value && patch({ time: e.target.value })} />
        </label>
      </div>
      <small className="hint">只重写生成的检索.md，不改主页和知识笔记。不可用的项目会跳过。{prefs.lastRun ? `上次更新 ${prefs.lastRun}。` : ''}</small>
    </section>
  )
}
