import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listProjectDir, readProjectFile } from './projectFiles'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-files-'))
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
  writeFileSync(join(root, 'src', 'app.ts'), 'export const ok = true\r\n')
  writeFileSync(join(root, 'README.md'), '# Hello\n')
  writeFileSync(join(root, 'bin.dat'), Buffer.from([0x01, 0x00, 0x02]))
  writeFileSync(join(root, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('projectFiles', () => {
  it('lists directories first and hides noisy dirs unless showIgnored is true', async () => {
    const defaultList = await listProjectDir(root)
    expect(defaultList.entries.map((e) => e.name)).toEqual(['src', 'bin.dat', 'pic.png', 'README.md'])

    const allList = await listProjectDir(root, '', { showIgnored: true })
    expect(allList.entries.map((e) => e.name)).toEqual(['node_modules', 'src', 'bin.dat', 'pic.png', 'README.md'])
    expect(allList.entries[0]?.ignored).toBe(true)
  })

  it('previews text, markdown, image, and binary safely', async () => {
    expect(await readProjectFile(root, 'src/app.ts')).toMatchObject({
      kind: 'text',
      path: 'src/app.ts',
      text: 'export const ok = true\n',
      isMarkdown: false,
      truncated: false
    })
    expect(await readProjectFile(root, 'README.md')).toMatchObject({ kind: 'text', isMarkdown: true })
    expect(await readProjectFile(root, 'bin.dat')).toMatchObject({ kind: 'binary' })
    expect(await readProjectFile(root, 'pic.png')).toMatchObject({ kind: 'image', mime: 'image/png' })
  })

  it('blocks path traversal outside the repo root', async () => {
    await expect(listProjectDir(root, '../')).rejects.toMatchObject({ code: 'INVALID_PATH' })
    await expect(readProjectFile(root, '../secret.txt')).rejects.toMatchObject({ code: 'INVALID_PATH' })
  })
})
