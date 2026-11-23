import { useEffect, useRef } from 'react'
import { pickLinkedMulticaProject } from '../../core/multica/projectSync'
import { multicaProjectLinkUrl, multicaProjectPage } from '../../shared/multicaWeb'
import { useMulticaPageUrl, useMulticaWebProjects } from './queries'
import { useUi } from './stores/ui'

let skipProjectLink = false

/** 面板里点开项目后，不要再用工作台选中项把页面拉回去。 */
export function skipNextProjectLink(): void {
  skipProjectLink = true
}

/** 选中工作台仓库时，把内嵌 Multica 转到对应的项目页。正在看任务时不跳。 */
export function useMulticaProjectLink(): void {
  const projectId = useUi((s) => s.projectId)
  const pageUrl = useMulticaPageUrl()
  const web = useMulticaWebProjects(pageUrl)
  const linkedId = projectId && web.data ? pickLinkedMulticaProject(web.data.projects, projectId)?.id ?? null : null
  const slug = web.data?.slug
  const applied = useRef<string | null>(null)

  useEffect(() => {
    if (skipProjectLink) {
      skipProjectLink = false
      applied.current = projectId
      return
    }
    if (!projectId || !linkedId || applied.current === projectId) return
    applied.current = projectId
    const next = multicaProjectLinkUrl(useUi.getState().multicaUrl, multicaProjectPage(pageUrl, linkedId, slug))
    if (!next) return
    useUi.setState((state) => (state.multicaUrl === next ? state : { multicaUrl: next, multicaNav: state.multicaNav + 1 }))
  }, [projectId, linkedId, slug, pageUrl])
}
