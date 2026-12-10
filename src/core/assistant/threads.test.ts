import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AssistantThreadStore, conversationTitle, type StoredThread } from './threads'

let dir = ''

afterEach(() => {
  if (!dir) return
  rmSync(dir, { recursive: true, force: true })
  dir = ''
})

function thread(id: string, updatedAt: number, text = id): StoredThread {
  return {
    id,
    title: text,
    updatedAt,
    hist: [{ role: 'user', text }],
    messages: [{ role: 'user', text }],
    pending: null
  }
}

describe('conversationTitle', () => {
  it('uses the first user line and clips it', () => {
    const title = conversationTitle([{ role: 'user', text: '  第一句\n第二句  ' }, { role: 'assistant', text: '好' }])
    expect(title).toBe('第一句 第二句')
    expect(conversationTitle([{ role: 'user', text: '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九' }]).endsWith('…')).toBe(true)
    expect(conversationTitle([])).toBe('新对话')
  })
})

describe('AssistantThreadStore', () => {
  it('keeps the newest threads and the active id', () => {
    dir = mkdtempSync(join(tmpdir(), 'wb-assistant-'))
    const file = join(dir, 'nested', 'threads.json')
    const store = new AssistantThreadStore(file)
    store.save(thread('a', 1))
    store.save(thread('b', 3))
    expect(store.summaries().map((item) => item.id)).toEqual(['b', 'a'])
    expect(store.activeId).toBe('b')

    const reloaded = new AssistantThreadStore(file)
    expect(reloaded.get('a')?.messages[0]?.text).toBe('a')
    expect(reloaded.activeId).toBe('b')
  })

  it('drops a corrupt file and a removed active thread', () => {
    dir = mkdtempSync(join(tmpdir(), 'wb-assistant-'))
    const file = join(dir, 'threads.json')
    writeFileSync(file, '{')
    expect(new AssistantThreadStore(file).summaries()).toEqual([])

    const store = new AssistantThreadStore(file)
    store.save(thread('a', 1))
    store.remove('a')
    expect(store.summaries()).toEqual([])
    expect(store.activeId).toBeNull()
    expect(new AssistantThreadStore(file).activeId).toBeNull()
  })

  it('keeps only the latest 40 threads', () => {
    dir = mkdtempSync(join(tmpdir(), 'wb-assistant-'))
    const store = new AssistantThreadStore(join(dir, 'threads.json'))
    for (let i = 0; i < 45; i += 1) store.save(thread(`t${i}`, i))
    const ids = store.summaries().map((item) => item.id)
    expect(ids).toHaveLength(40)
    expect(ids[0]).toBe('t44')
    expect(ids).not.toContain('t0')
  })
})
