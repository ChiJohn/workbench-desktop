import { describe, expect, it } from 'vitest'
import { profileForWebUrl } from './webProfile'

const profiles = [
  { name: 'desktop-api.multica.ai', appUrl: undefined },
  { name: 'local', appUrl: 'http://localhost:3000' }
]

describe('profileForWebUrl', () => {
  it('uses the local profile for the embedded localhost page', () => {
    expect(profileForWebUrl('http://127.0.0.1:3000', profiles, 'desktop-api.multica.ai')).toBe('local')
    expect(profileForWebUrl(undefined, profiles, 'desktop-api.multica.ai')).toBe('local')
  })

  it('keeps the cloud profile when the page is the cloud site', () => {
    expect(profileForWebUrl('https://multica.ai/jinbi/issues', profiles, 'desktop-api.multica.ai')).toBe('desktop-api.multica.ai')
  })
})
