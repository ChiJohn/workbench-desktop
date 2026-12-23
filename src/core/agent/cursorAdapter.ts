import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentModelOption } from '../../shared/types'
import { findCursorAgent, type WriterFs } from '../report/writer'
import { killTree } from '../runner/killTree'
import { buildCursorChatArgs, parseCursorModelsOutput, parseCursorStreamLine, type AgentAdapter, type AgentTurnContext } from './protocol'

const MODELS_CACHE_MS = 10 * 60_000
const MODELS_TIMEOUT_MS = 30_000

/** Windows 下若父进程继承自 Git Bash，cursor-agent 会用 bash 执行 PowerShell hook 导致语法报错 */
function cursorChildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  if (process.platform === 'win32') {
    delete env.SHELL
    delete env.MSYSTEM
    delete env.EXEPATH
  }
  return env
}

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
  private modelsCache: { at: number; items: AgentModelOption[] } | null = null
  private modelsInflight: Promise<AgentModelOption[]> | null = null

  constructor(private readonly getCustomPath: () => string | undefined = () => undefined) {}

  resolveDir(): string | null {
    return findCursorAgent(this.getCustomPath()?.trim(), process.env, nodeFs)
  }

  isAvailable(): boolean {
    return Boolean(this.resolveDir())
  }

  async listModels(force = false): Promise<AgentModelOption[]> {
    if (!force && this.modelsCache && Date.now() - this.modelsCache.at < MODELS_CACHE_MS) {
      return this.modelsCache.items
    }
    if (this.modelsInflight) return this.modelsInflight
    const dir = this.resolveDir()
    if (!dir) throw new Error('找不到 cursor-agent，请在「设置 → 汇报」确认安装目录')

    const promise = new Promise<AgentModelOption[]>((resolve, reject) => {
      let stdout = ''
      let stderr = ''
      let settled = false
      const child = spawn(join(dir, 'node.exe'), [join(dir, 'index.js'), '--list-models'], {
        cwd: dir,
        env: cursorChildEnv(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        if (child.pid) void killTree(child.pid).catch(() => undefined)
        reject(new Error('获取模型列表超时'))
      }, MODELS_TIMEOUT_MS)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk
      })
      child.once('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new Error(`获取模型列表失败：${error.message}`))
      })
      child.once('close', (code) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (code !== 0 && !stdout.trim()) {
          reject(new Error(stderr.trim() || `获取模型列表失败（退出码 ${code}）`))
          return
        }
        const items = parseCursorModelsOutput(stdout)
        if (!items.length) {
          reject(new Error('未解析到可用模型，请确认 cursor-agent 已登录'))
          return
        }
        this.modelsCache = { at: Date.now(), items }
        resolve(items)
      })
    }).finally(() => {
      this.modelsInflight = null
    })

    this.modelsInflight = promise
    return promise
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
      model: ctx.selectedModel,
      remoteSessionId: ctx.remoteSessionId,
      prompt: ctx.prompt
    })

    await new Promise<void>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = spawn(join(dir, 'node.exe'), args, {
          cwd: ctx.cwd,
          env: cursorChildEnv(),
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