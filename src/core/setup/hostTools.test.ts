import { describe, expect, it } from 'vitest'
import { cursorAgentInstalled, hostTools } from './hostTools'

const none = { git: false, node: false, wechat: false, multica: false, claude: false, cursor: false }

describe('host tools', () => {
  it('lists every tool and treats Claude or Cursor as one item', () => {
    const missing = hostTools(none)
    expect(missing.map((item) => item.id)).toEqual(['git', 'node', 'wechat', 'multica', 'ai'])
    expect(missing.every((item) => !item.ok && item.hint)).toBe(true)
    expect(hostTools({ ...none, claude: true }).find((item) => item.id === 'ai')?.ok).toBe(true)
    expect(hostTools({ ...none, cursor: true }).find((item) => item.id === 'ai')?.ok).toBe(true)
  })

  it('recognises a cursor-agent install directory', () => {
    const env = { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }
    expect(cursorAgentInstalled(env, (path) => path.endsWith('cursor-agent\\versions'))).toBe(true)
    expect(cursorAgentInstalled(env, () => false)).toBe(false)
    expect(cursorAgentInstalled({}, () => true)).toBe(false)
  })
})
