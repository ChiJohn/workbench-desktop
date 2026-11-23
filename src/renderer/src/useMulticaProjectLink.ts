import { useEffect } from 'react'
import { pickLinkedMulticaProject } from '../../core/multica/projectSync'
import { multicaProjectPage } from '../../shared/multicaWeb'
import { useMulticaWebProjects, usePrefs } from './queries'
import { useUi } from './stores/ui'

let skipProjectLink = false

/** 面板里点开项目后，不要再用工作台选中项把页面拉回去。 */
export function skipNextProjectLink(): void {
  skipProjectLink = true
}

/** 选中工作台仓库时，把内嵌 Multica 转到对应的项目页。 */
export function useMulticaProjectLink(): void {
  const projectId = useUi((s) => s.projectId)
  const web = useMulticaWebProjects()
  const prefs = usePrefs()
  const linkedId = projectId && web.data ? pickLinkedMulticaProject(web.data.projects, projectId)?.id ?? null : null
  const slug = web.data?.slug
  const webUrl = prefs.data?.multica?.webUrl

  useEffect(() => {
    if (skipProjectLink) {
      skipProjectLink = false
      return
    }
    if (!projectId || !linkedId) return
    const url = multicaProjectPage(webUrl, linkedId, slug)
    useUi.setState((state) => (state.multicaUrl === url ? state : { multicaUrl: url, multicaNav: state.multicaNav + 1 }))
  }, [projectId, linkedId, slug, webUrl])
}
