import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyInbox, ingestDroppedFile } from './inbox'

let vault: string
afterEach(() => vault && rmSync(vault, { recursive: true, force: true }))

describe('inbox classify', () => {
  it('promotes an image to 排错 when the text is an error', () => {
    expect(classifyInbox('shot.png', 'TypeError: cannot read properties')).toMatchObject({ category: '排错' })
  })

  it('keeps a plain screenshot and a spreadsheet in their own categories', () => {
    expect(classifyInbox('screen.png', '')).toMatchObject({ category: '截图', title: 'screen' })
    expect(classifyInbox('名单.csv', '姓名,电话')).toMatchObject({ category: '表格' })
  })
})

describe('inbox store', () => {
  it('copies a text file into the vault and writes a knowledge note', async () => {
    vault = mkdtempSync(join(tmpdir(), 'wb-inbox-'))
    const source = join(vault, '接口说明.md')
    writeFileSync(source, '# 登录接口\n\n请求体里带 token。\n', 'utf8')
    const item = await ingestDroppedFile(vault, source, async () => ({ text: '', meaning: '' }), new Date('2026-10-27T12:00:00'))
    expect(item.category).toBe('接口')
    expect(item.filePath).toBe('附件/收件/2026-10-27/接口说明.md')
    expect(item.notePath.startsWith('知识/2026-10-27-')).toBe(true)
    const note = readFileSync(join(vault, item.notePath), 'utf8')
    expect(note).toContain('![[附件/收件/2026-10-27/接口说明.md]]')
    expect(note).toContain('登录接口')
  })

  it('archives an image without OCR unless recognition is turned on', async () => {
    vault = mkdtempSync(join(tmpdir(), 'wb-inbox-'))
    const source = join(vault, 'shot.png')
    writeFileSync(source, Buffer.from([1, 2, 3]))
    let called = false
    const item = await ingestDroppedFile(
      vault,
      source,
      async () => {
        called = true
        return { text: '不应出现', meaning: '不应出现' }
      },
      new Date('2026-10-27T12:00:00')
    )
    expect(called).toBe(false)
    expect(item.category).toBe('截图')
    expect(item.warning).toBe('已关闭图片识别，只归档')
    const note = readFileSync(join(vault, item.notePath), 'utf8')
    expect(note).toContain('没有做文字和图意识别')
    expect(note).not.toContain('## 图意')
    expect(note).not.toContain('## 识别')
    expect(note).not.toContain('不应出现')
  })

  it('recognizes an image only when OCR is turned on', async () => {
    vault = mkdtempSync(join(tmpdir(), 'wb-inbox-'))
    const source = join(vault, 'shot.png')
    writeFileSync(source, Buffer.from([1, 2, 3]))
    let called = false
    const item = await ingestDroppedFile(
      vault,
      source,
      async () => {
        called = true
        return { text: '登录报错', meaning: '一张报错截图' }
      },
      new Date('2026-10-27T12:00:00'),
      { ocr: true }
    )
    expect(called).toBe(true)
    expect(item.category).toBe('排错')
    const note = readFileSync(join(vault, item.notePath), 'utf8')
    expect(note).toContain('## 识别')
    expect(note).toContain('登录报错')
    expect(note).toContain('## 图意')
  })

  it('refuses a directory', async () => {
    vault = mkdtempSync(join(tmpdir(), 'wb-inbox-'))
    await expect(ingestDroppedFile(vault, vault, async () => ({ text: '', meaning: '' }))).rejects.toMatchObject({ code: 'INBOX_DIRECTORY' })
  })
})
