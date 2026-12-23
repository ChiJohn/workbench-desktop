import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildReleaseInfo, resolveReleaseAppPath } from './releaseInfo'

const dirs: string[] = []

function makeTmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-rel-info-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe('resolveReleaseAppPath', () => {
  it('returns activeWorktreePath when it already matches registeredPath', () => {
    const reg = 'D:\\job\\code\\lv-charge'
    expect(resolveReleaseAppPath(reg, reg, [{ path: 'D:/job/code/lv-charge' }], () => false)).toBe(reg)
  })

  it('re-attaches monorepo subpath when activeWorktreePath is the main repo root', () => {
    const root = makeTmp()
    const appDir = join(root, 'apps', 'groupbuy')
    mkdirSync(appDir, { recursive: true })
    const result = resolveReleaseAppPath(appDir, root, [{ path: root }])
    expect(resolve(result).toLowerCase()).toBe(resolve(appDir).toLowerCase())
  })

  it('re-attaches monorepo subpath onto a linked worktree', () => {
    const main = makeTmp()
    const wt = makeTmp()
    const mainApp = join(main, 'apps', 'groupbuy')
    const wtApp = join(wt, 'apps', 'groupbuy')
    mkdirSync(mainApp, { recursive: true })
    mkdirSync(wtApp, { recursive: true })
    const result = resolveReleaseAppPath(mainApp, wt, [{ path: main }, { path: wt }])
    expect(resolve(result).toLowerCase()).toBe(resolve(wtApp).toLowerCase())
  })

  it('falls back to activeWorktreePath when subpath does not exist in linked worktree', () => {
    const main = makeTmp()
    const wt = makeTmp()
    const mainApp = join(main, 'apps', 'groupbuy')
    mkdirSync(mainApp, { recursive: true })
    const result = resolveReleaseAppPath(mainApp, wt, [{ path: main }, { path: wt }])
    expect(result).toBe(wt)
  })

  it('does not treat sibling folder starting with same prefix as subpath', () => {
    const base = makeTmp()
    const repo = join(base, 'app')
    const sibling = join(base, 'app-extra')
    mkdirSync(repo, { recursive: true })
    mkdirSync(sibling, { recursive: true })
    expect(resolveReleaseAppPath(sibling, repo, [{ path: repo }])).toBe(repo)
  })
})

describe('buildReleaseInfo monorepo app', () => {
  it('detects build:weapp scripts from the sub-app directory rather than monorepo root', async () => {
    const root = makeTmp()
    const appDir = join(root, 'apps', 'groupbuy')
    const distDir = join(appDir, 'dist-upload')
    mkdirSync(distDir, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { 'build:merchant': 'pnpm -F m build' } }))
    writeFileSync(
      join(appDir, 'package.json'),
      JSON.stringify({
        version: '1.2.3',
        scripts: { 'build:weapp': 'taro build --type weapp', 'build:weapp:upload': 'taro build --type weapp --mode upload' }
      })
    )
    writeFileSync(join(distDir, 'project.config.json'), JSON.stringify({ appid: 'wx123' }))

    const resolvedApp = resolveReleaseAppPath(appDir, root, [{ path: root }])
    const info = await buildReleaseInfo({ repoPath: resolvedApp, root: distDir, repoPrefs: {}, status: null })
    expect(info.native).toBe(false)
    expect(info.envs.map((e) => e.script)).toEqual(['build:weapp', 'build:weapp:upload'])
    expect(info.appid).toBe('wx123')
    expect(info.defaultVersion).toBe('1.2.3')
  })
})