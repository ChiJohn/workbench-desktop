import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readLocalCnbTriggers } from './localConfig'

let root: string

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

describe('readLocalCnbTriggers', () => {
  it('reads web_trigger.yml from the working tree and ignores .cnb.yml', async () => {
    root = await mkdtemp(join(tmpdir(), 'cnb-local-'))
    await mkdir(join(root, '.cnb'))
    await writeFile(
      join(root, '.cnb', 'web_trigger.yml'),
      'branch:\n  - reg: ^main$\n    buttons:\n      - name: 构建\n        event: api_trigger\n'
    )
    await writeFile(join(root, '.cnb.yml'), 'main:\n  api_trigger_other:\n    - stages: []\n')

    const listed = await readLocalCnbTriggers(root, 'main')
    expect(listed.missing).toBeNull()
    expect(listed.options.map((item) => item.name)).toEqual(['构建'])
  })

  it('falls back to .cnb.yml when web_trigger.yml is absent', async () => {
    root = await mkdtemp(join(tmpdir(), 'cnb-local-'))
    await writeFile(join(root, '.cnb.yml'), 'main:\n  api_trigger:\n    - stages: []\n')

    const listed = await readLocalCnbTriggers(root, 'main')
    expect(listed.options.map((item) => item.event)).toEqual(['api_trigger'])
  })

  it('reports a missing file when neither config is in the working tree', async () => {
    root = await mkdtemp(join(tmpdir(), 'cnb-local-'))
    expect(await readLocalCnbTriggers(root, 'main')).toEqual({ options: [], patterns: [], missing: 'file' })
  })
})
