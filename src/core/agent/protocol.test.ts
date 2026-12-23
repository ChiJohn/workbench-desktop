import { describe, expect, it } from 'vitest'
import {
  buildAgentTerminalCommand,
  buildCursorChatArgs,
  parseCursorModelsOutput,
  parseCursorStreamLine
} from './protocol'

describe('parseCursorStreamLine', () => {
  it('parses system init metadata', () => {
    const line = JSON.stringify({
      type: 'system',
      subtype: 'init',
      session_id: 'abc-123',
      model: 'Grok 4.7 256K High'
    })
    expect(parseCursorStreamLine(line)).toEqual({
      kind: 'meta',
      model: 'Grok 4.7 256K High',
      remoteSessionId: 'abc-123'
    })
  })

  it('parses thinking delta', () => {
    const line = JSON.stringify({ type: 'thinking', subtype: 'delta', text: 'Let me check', timestamp_ms: 1 })
    expect(parseCursorStreamLine(line)).toEqual({ kind: 'thinking_delta', text: 'Let me check' })
  })

  it('distinguishes streaming assistant delta from consolidated message', () => {
    const partial = JSON.stringify({
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'OK' }] },
      timestamp_ms: 1797994483827
    })
    const final = JSON.stringify({
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'OK' }] }
    })
    expect(parseCursorStreamLine(partial)).toEqual({ kind: 'message_delta', text: 'OK' })
    expect(parseCursorStreamLine(final)).toEqual({ kind: 'message_replace', text: 'OK' })
  })

  it('parses tool_call events', () => {
    const started = JSON.stringify({
      type: 'tool_call',
      subtype: 'started',
      call_id: 'c1',
      tool_call: { readToolCall: { args: { path: 'src/index.ts' } } }
    })
    expect(parseCursorStreamLine(started)).toEqual({
      kind: 'tool_call',
      tool: { id: 'c1', name: 'readToolCall', summary: 'src/index.ts', status: 'running' }
    })
  })

  it('parses result error and success', () => {
    expect(parseCursorStreamLine(JSON.stringify({ type: 'result', is_error: false, result: 'OK' }))).toEqual({
      kind: 'result',
      ok: true,
      text: 'OK'
    })
    expect(parseCursorStreamLine(JSON.stringify({ type: 'result', is_error: true, result: 'boom' }))).toEqual({
      kind: 'result',
      ok: false,
      text: 'boom'
    })
  })

  it('ignores non-JSON lines', () => {
    expect(parseCursorStreamLine('not json')).toBeNull()
  })
})

describe('buildCursorChatArgs', () => {
  it('omits --mode in agent mode and includes --resume when session exists', () => {
    expect(
      buildCursorChatArgs({
        scriptPath: 'index.js',
        cwd: 'D:\\repo',
        mode: 'agent',
        remoteSessionId: 's-1',
        prompt: 'hi'
      })
    ).toEqual(['index.js', '-p', '--output-format', 'stream-json', '--stream-partial-output', '--trust', '--workspace', 'D:\\repo', '--resume', 's-1', 'hi'])
  })

  it('adds --mode ask in ask mode', () => {
    const args = buildCursorChatArgs({
      scriptPath: 'index.js',
      cwd: 'D:\\repo',
      mode: 'ask',
      remoteSessionId: null,
      prompt: 'hi'
    })
    expect(args).toContain('--mode')
    expect(args).toContain('ask')
    expect(args).not.toContain('--resume')
  })

  it('adds --model when explicitly selected and omits it for auto', () => {
    const withModel = buildCursorChatArgs({
      scriptPath: 'index.js',
      cwd: 'D:\\repo',
      mode: 'agent',
      model: 'claude-4-sonnet',
      remoteSessionId: null,
      prompt: 'hi'
    })
    expect(withModel).toContain('--model')
    expect(withModel).toContain('claude-4-sonnet')

    const withAuto = buildCursorChatArgs({
      scriptPath: 'index.js',
      cwd: 'D:\\repo',
      mode: 'agent',
      model: 'auto',
      remoteSessionId: null,
      prompt: 'hi'
    })
    expect(withAuto).not.toContain('--model')
  })
})

describe('parseCursorModelsOutput', () => {
  it('strips ANSI/zero-width chars, skips headers/tips, marks auto default, and dedupes', () => {
    const output = [
      '\u001b[1mAvailable models\u001b[0m',
      'auto - Auto (default)\u200B',
      '\u001b[32mclaude-4-sonnet\u001b[0m - Claude 4 Sonnet\uFEFF',
      'claude-4-sonnet - Duplicate Claude',
      'gpt-5[reasoning=high] - GPT 5 High',
      'Tip: use --model <id> to override'
    ].join('\n')
    expect(parseCursorModelsOutput(output)).toEqual([
      { id: 'auto', label: 'Auto (default)', isDefault: true },
      { id: 'claude-4-sonnet', label: 'Claude 4 Sonnet' },
      { id: 'gpt-5[reasoning=high]', label: 'GPT 5 High' }
    ])
  })
})

describe('buildAgentTerminalCommand', () => {
  it('resumes cursor-agent when session id is safe', () => {
    expect(buildAgentTerminalCommand('cursor', 'ab628-10c')).toBe('cursor-agent --resume ab628-10c')
    expect(buildAgentTerminalCommand('cursor', 'bad;id')).toBe('cursor-agent')
    expect(buildAgentTerminalCommand('cursor', null, { shellKind: 'bash' })).toBe('cursor-agent.cmd')
    expect(
      buildAgentTerminalCommand('cursor', 'ab628-10c', {
        shellKind: 'bash',
        cursorDir: 'C:\\Users\\me\\AppData\\Local\\cursor-agent\\versions\\2026.12.15-99da7c2',
        model: 'claude-4-sonnet'
      })
    ).toBe('"C:/Users/me/AppData/Local/cursor-agent/versions/2026.12.15-99da7c2/node.exe" "C:/Users/me/AppData/Local/cursor-agent/versions/2026.12.15-99da7c2/index.js" --model claude-4-sonnet --resume ab628-10c')
    expect(buildAgentTerminalCommand('cursor', null, { model: 'auto' })).toBe('cursor-agent')
    expect(buildAgentTerminalCommand('cursor', null, { model: 'bad;rm' })).toBe('cursor-agent')
    expect(
      buildAgentTerminalCommand('cursor', null, {
        shellKind: 'powershell',
        cursorDir: 'C:/cursor-agent/versions/v1'
      })
    ).toBe("& 'C:\\cursor-agent\\versions\\v1\\node.exe' 'C:\\cursor-agent\\versions\\v1\\index.js'")
    expect(buildAgentTerminalCommand('claude')).toBe('claude')
    expect(buildAgentTerminalCommand('codex')).toBe('codex')
    expect(buildAgentTerminalCommand('acp')).toBeNull()
  })
})