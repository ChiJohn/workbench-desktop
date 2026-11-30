import { describe, expect, it } from 'vitest'
import { parseDaemonStatus, shouldStartLocalDaemon } from './localDaemon'

const local = { status: 'running', serverUrl: 'http://127.0.0.1:8080' }
const cloud = { status: 'running', serverUrl: 'https://api.multica.ai' }
const stopped = { status: 'stopped' }

describe('shouldStartLocalDaemon', () => {
  it('starts when every daemon is stopped', () => {
    expect(shouldStartLocalDaemon([stopped, stopped])).toBe(true)
  })

  it('leaves an existing local daemon alone', () => {
    expect(shouldStartLocalDaemon([local, stopped])).toBe(false)
    expect(shouldStartLocalDaemon([stopped, { status: 'running', serverUrl: 'http://localhost:8080' }])).toBe(false)
  })

  it('starts a local daemon when the only running one belongs to the cloud desktop profile', () => {
    expect(shouldStartLocalDaemon([cloud, stopped])).toBe(true)
  })

  it('does not start when a status check failed', () => {
    expect(shouldStartLocalDaemon([null, stopped])).toBe(false)
    expect(shouldStartLocalDaemon([])).toBe(false)
  })
})

describe('parseDaemonStatus', () => {
  it('reads status and server url', () => {
    expect(parseDaemonStatus('{"status":"running","server_url":"http://localhost:8080"}')).toEqual({
      status: 'running',
      serverUrl: 'http://localhost:8080'
    })
  })

  it('returns null for non-json output', () => {
    expect(parseDaemonStatus('Daemon is not running.')).toBeNull()
  })
})
