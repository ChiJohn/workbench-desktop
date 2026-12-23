import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { findCursorAgent, type WriterFs } from '../report/writer'
import { killTree } from '../runner/killTree'
import { buildCursorChatArgs, parseCursorStreamLine, type AgentAdapter, type AgentTurnContext } from './protocol'

const nodeFs: WriterFs = {
  exists: (p) => existsSync(p),
  list: (dir) => {
    try {
      return readdirSync(dir)
    } catch {
      return []
    }
  }
}

export class CursorStreamAdapter implements AgentAdapter {
  readonly id = 'cursor' as const
  readonly label = 'cursor-agent'
  private readonly running = new Map<string, { child: ChildProcessWithoutNullStreams; cancelled: boolean }>()

  constructor(private readonly getCustomPath: () => string | undefined = () => undefined) {}

  resolveDir(): string | null {
    return findCursorAgent(this.getCustomPath()?.trim(), process.env, nodeFs)
  }

  isAvailable(): boolean {
    return Boolean(this.resolveDir())
  }

  async runTurn(ctx: AgentTurnContext): Promise<void> {
    const dir = findCursorAgent(this.getCustomPath()?.trim(), process.env, nodeFs)
    if (!dir) {
      throw new Error('找不到 cursor-agent，请在「设置 → 汇报」确认安装目录')
    }
    const existing = this.running.get(ctx.sessionId)
    if (existing) {
      throw new Error('当前对话正在生成中，请先等待完成或点击停止')
    }

    const args = buildCursorChatArgs({
      scriptPath: join(dir, 'index.js'),
      cwd: ctx.cwd,
      mode: ctx.mode,
      remoteSessionId: ctx.remoteSessionId,
      prompt: ctx.prompt
    })

    await new Promise<void>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = spawn(join(dir, 'node.exe'), args, {
          cwd: ctx.cwd,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe']
        })
      } catch (error) {
        reject(new Error(`cursor-agent 启动失败：${(error as Error).message}`))
        return
      }
      const entry = { child, cancelled: false }
      this.running.set(ctx.sessionId, entry)

      let buffer = ''
      let stderr = ''
      let resultError: string | null = null
      let settled = false

      const finish = (err?: Error) => {
        if (settled) return
        settled = true
        this.running.delete(ctx.sessionId)
        if (err) reject(err)
        else resolve()
      }

      const handleLine = (line: string) => {
        const event = parseCursorStreamLine(line)
        if (!event) return
        if (event.kind === 'result') {
          if (!event.ok) resultError = event.text.trim() || 'cursor-agent 返回错误'
          return
        }
        ctx.emit(event)
      }

      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) handleLine(line)
      })

      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk
        if (stderr.length > 8000) stderr = stderr.slice(-8000)
      })

      child.once('error', (error) => {
        finish(new Error(`cursor-agent 进程异常：${error.message}`))
      })

      child.once('close', (code) => {
        if (buffer.trim()) handleLine(buffer)
        if (entry.cancelled) {
          finish()
          return
        }
        if (resultError) {
          finish(new Error(resultError))
          return
        }
        if (code !== 0 && code !== null) {
          const detail = stderr.trim().split(/\r?\n/).find((l) => l.trim() && !/^cursor-retrieval:/i.test(l.trim()))
          finish(new Error(detail || `cursor-agent 退出码 ${code}`))
          return
        }
        finish()
      })
    })
  }

  async cancel(sessionId: string): Promise<void> {
    const entry = this.running.get(sessionId)
    if (!entry) return
    entry.cancelled = true
    if (entry.child.pid) await killTree(entry.child.pid).catch(() => undefined)
  }

  async disposeAll(): Promise<void> {
    await Promise.all([...this.running.keys()].map((id) => this.cancel(id)))
  }
}