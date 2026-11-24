import { describe, expect, it } from 'vitest'
import {
  CLOUD_MULTICA_WEB_URL,
  DEFAULT_MULTICA_WEB_URL,
  isEmbeddableMulticaUrl,
  isExternalAuthUrl,
  isMulticaAppPage,
  multicaIssueKeyFromUrl,
  multicaIssuePage,
  multicaPanelUrl,
  multicaProjectIdFromUrl,
  multicaProjectLinkUrl,
  multicaProjectPage,
  normalizeMulticaWebUrl
} from '../../shared/multicaWeb'

describe('multica web url', () => {
  it('defaults to the local docker root', () => {
    expect(normalizeMulticaWebUrl('')).toBe(DEFAULT_MULTICA_WEB_URL)
    expect(normalizeMulticaWebUrl(undefined)).toBe('http://localhost:3000')
  })

  it('keeps a configured cloud page and a bare host', () => {
    expect(normalizeMulticaWebUrl('https://multica.ai/jinbi/issues/')).toBe(CLOUD_MULTICA_WEB_URL)
    expect(normalizeMulticaWebUrl('localhost:3000')).toBe('http://localhost:3000')
  })

  it('moves an issue onto the configured origin and keeps the path', () => {
    expect(multicaPanelUrl('https://multica.ai/jinbi/issues/JINB-1', 'http://localhost:3000')).toBe(
      'http://localhost:3000/jinbi/issues/JINB-1'
    )
  })

  it('keeps the issue on the cloud when that page is configured', () => {
    expect(multicaPanelUrl('https://www.multica.ai/jinbi/issues/JINB-1?tab=comments', CLOUD_MULTICA_WEB_URL)).toBe(
      'https://multica.ai/jinbi/issues/JINB-1?tab=comments'
    )
  })

  it('opens the configured page when there is no specific link', () => {
    expect(multicaPanelUrl(undefined, CLOUD_MULTICA_WEB_URL)).toBe(CLOUD_MULTICA_WEB_URL)
  })

  it('leaves other sites outside the panel', () => {
    expect(multicaPanelUrl('https://www.tapd.cn/123', DEFAULT_MULTICA_WEB_URL)).toBeNull()
    expect(isEmbeddableMulticaUrl('https://example.com', DEFAULT_MULTICA_WEB_URL)).toBe(false)
  })

  it('builds a project page on the configured origin', () => {
    expect(multicaProjectPage('http://localhost:3000', '57b63fad-3b9a-4af7-b7a7-401c37c9fef6', 'jinbi')).toBe(
      'http://localhost:3000/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6'
    )
    expect(multicaProjectPage('https://multica.ai/jinbi/issues', '57b63fad-3b9a-4af7-b7a7-401c37c9fef6')).toBe(
      'https://multica.ai/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6'
    )
  })

  it('does not replace an open issue with the linked project page', () => {
    const projectPage = 'http://localhost:3000/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6'
    expect(multicaProjectLinkUrl('http://localhost:3000/jinbi/issues/JINB-1', projectPage)).toBeNull()
    expect(multicaProjectLinkUrl('http://localhost:3000/jinbi/issues', projectPage)).toBe(projectPage)
    expect(multicaProjectLinkUrl(projectPage, projectPage)).toBeNull()
  })

  it('builds an issue page and reads the identifier back', () => {
    expect(multicaIssuePage('http://localhost:3000', 'JINB-1', 'jinbi')).toBe('http://localhost:3000/jinbi/issues/JINB-1')
    expect(multicaIssueKeyFromUrl('http://localhost:3000/jinbi/issues/JINB-1')).toBe('JINB-1')
    expect(multicaIssueKeyFromUrl('http://localhost:3000/jinbi/issues/JINB-1?tab=comments')).toBe('JINB-1')
    expect(multicaIssueKeyFromUrl('http://localhost:3000/jinbi/issues')).toBeNull()
    expect(multicaIssueKeyFromUrl('https://example.com/jinbi/issues/JINB-1')).toBeNull()
    expect(isMulticaAppPage('http://localhost:3000/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6')).toBe(true)
    expect(isMulticaAppPage('http://localhost:3000/_next/static/chunks/app.js')).toBe(false)
  })

  it('reads a project id only from a project page', () => {
    expect(multicaProjectIdFromUrl('http://localhost:3000/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6')).toBe(
      '57b63fad-3b9a-4af7-b7a7-401c37c9fef6'
    )
    expect(multicaProjectIdFromUrl('http://localhost:3000/jinbi/issues')).toBeNull()
    expect(multicaProjectIdFromUrl('https://example.com/jinbi/projects/57b63fad-3b9a-4af7-b7a7-401c37c9fef6')).toBeNull()
  })

  it('embeds cloud, the local multica port, and the configured origin', () => {
    expect(isEmbeddableMulticaUrl(CLOUD_MULTICA_WEB_URL, DEFAULT_MULTICA_WEB_URL)).toBe(true)
    expect(isEmbeddableMulticaUrl('http://127.0.0.1:3000/jinbi/issues', DEFAULT_MULTICA_WEB_URL)).toBe(true)
    expect(isEmbeddableMulticaUrl('http://192.168.1.8:3000/jinbi', 'http://192.168.1.8:3000')).toBe(true)
  })

  it('recognizes the Google sign-in host', () => {
    expect(isExternalAuthUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=1')).toBe(true)
    expect(isExternalAuthUrl('https://multica.ai/login')).toBe(false)
    expect(isExternalAuthUrl('http://localhost:3000/login')).toBe(false)
  })

  it('leaves other localhost ports for the external browser', () => {
    expect(isEmbeddableMulticaUrl('http://localhost:5173/', DEFAULT_MULTICA_WEB_URL)).toBe(false)
    expect(isEmbeddableMulticaUrl('http://127.0.0.1:8080/app', DEFAULT_MULTICA_WEB_URL)).toBe(false)
    expect(multicaPanelUrl('http://localhost:5173/', DEFAULT_MULTICA_WEB_URL)).toBeNull()
  })
})
