import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pageTitle, parseApis, parseAppConfig, renderLookup } from './catalog'
import { scanRepo } from './scanRepo'

const APP = `
export default {
  pages: [
    'pages/tabBar/index/index',
    // 'pages/hidden/index',
  ],
  subpackages: [
    { root: 'user', pages: ['pages/wallet/index'] }
  ],
  tabBar: {
    list: [{ pagePath: 'pages/tabBar/index/index', text: '充电中' }]
  }
}
`

let dir = ''

afterEach(() => {
  if (!dir) return
  rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('lookup catalog', () => {
  it('reads pages, skips comments, and keeps tab names', () => {
    expect(parseAppConfig(APP).map((item) => `${item.route}|${item.tab ?? ''}`)).toEqual(['pages/tabBar/index/index|充电中', 'user/pages/wallet/index|'])
  })

  it('reads a literal page title and api path, skipping navigations', () => {
    expect(pageTitle('<NavTitle title="我的钱包" />')).toBe('我的钱包')
    const routes = new Set(['user/pages/wallet/index'])
    expect(parseApis('request.post("/myBalance")\nrequest.post("/user/pages/wallet/index")\nrequest.get(`/chargeTip/${id}`)', routes)).toEqual([{ method: 'POST', path: '/myBalance' }])
  })

  it('scans a fixture repo into a searchable note', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wb-lookup-'))
    mkdirSync(join(dir, 'src', 'pages', 'tabBar', 'index'), { recursive: true })
    mkdirSync(join(dir, 'src', 'user', 'pages', 'wallet'), { recursive: true })
    writeFileSync(join(dir, 'src', 'app.config.ts'), APP)
    writeFileSync(join(dir, 'src', 'pages', 'tabBar', 'index', 'index.tsx'), '<NavTitle title="" />')
    writeFileSync(join(dir, 'src', 'user', 'pages', 'wallet', 'index.tsx'), '<NavTitle title="我的钱包" />\nrequest.post("/myBalance")')
    const scanned = await scanRepo(dir)
    expect(scanned.pages).toEqual([
      { name: '充电中', route: 'pages/tabBar/index/index', file: 'src/pages/tabBar/index/index.tsx' },
      { name: '我的钱包', route: 'user/pages/wallet/index', file: 'src/user/pages/wallet/index.tsx' }
    ])
    expect(scanned.apis).toEqual([{ name: 'myBalance', method: 'POST', path: '/myBalance', file: 'src/user/pages/wallet/index.tsx' }])
    const note = renderLookup('驴充充小程序', scanned.pages, scanned.apis, '2026-12-11')
    expect(note).toContain('generated: true')
    expect(note).toContain('`user/pages/wallet/index`')
    expect(note).toContain('`POST /myBalance`')
  })
})
