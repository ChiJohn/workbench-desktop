import type { CommitMessageSuggestion } from '../../shared/types'
import { cleanOutput } from '../report/writer'
import { AppError } from '../result'

interface CommitMaterial {
  files: { code: string; path: string }[]
  diff: string
  recentSubjects?: string[]
  branch?: string | null
}

const MAX_FILE_LIST_CHARS = 6_000

export function buildCommitPrompt(input: CommitMaterial): string {
  const fileLines = input.files.map((f) => `${f.code.trim() || 'M'} ${f.path}`).join('\n')
  const trimmedFiles =
    fileLines.length > MAX_FILE_LIST_CHARS
      ? `${fileLines.slice(0, MAX_FILE_LIST_CHARS)}\n…（文件列表已截断）`
      : fileLines
  const recent =
    input.recentSubjects && input.recentSubjects.length > 0
      ? `\n近期提交风格：\n${input.recentSubjects.map((s) => `- ${s}`).join('\n')}\n`
      : ''
  const diffBlock = input.diff.trim()
    ? input.diff.trim()
    : '（diff 已省略或过大，请仅根据上方文件列表推断改动）'

  return `请根据以下 Git 改动生成一条中文提交信息（Conventional Commits）。
只输出提交信息正文，不要解释、引号、代码块或 Co-authored-by trailer。

规则：
- 第一行：\`<type>: <简明中文摘要>\`（type 取 feat/fix/refactor/perf/style/test/chore/docs），不超过 50 字，末尾不加句号。
- 仅在有多个独立改动时，空一行后补充 2~4 条简短 \`- \` 要点；否则只输出第一行。
- 只使用下面提供的信息，不要调用任何工具或读取其他文件。
${recent}
Branch: ${input.branch || '(detached)'}

Files (${input.files.length}):
${trimmedFiles}

Diff:
\`\`\`diff
${diffBlock}
\`\`\`
`
}

export function cleanCommitMessage(raw: string): string {
  let text = cleanOutput(raw)
  // 匹配 Orca：去掉 cursor-agent 偶尔在首行输出的路由提示
  text = text.replace(/^> Auto routed to [^\r\n]+(?:\r?\n|$)/u, '').trim()
  const fence = /^```[a-z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(text)
  if (fence) text = fence[1].trim()
  // 去掉首尾引号或前缀说明
  text = text.replace(/^(?:commit\s*message|提交信息)\s*[:：]\s*/i, '').trim()
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim()
  }
  const nl = text.indexOf('\n')
  if (nl === -1) return text.replace(/[.。]+$/g, '').trimEnd()
  const subject = text.slice(0, nl).trim().replace(/[.。]+$/g, '').trimEnd()
  const body = text.slice(nl + 1).trim()
  return body ? `${subject}\n\n${body}` : subject
}

export async function suggestCommitMessage(
  input: CommitMaterial,
  run: (prompt: string) => Promise<string>
): Promise<CommitMessageSuggestion> {
  try {
    const message = cleanCommitMessage(await run(buildCommitPrompt(input)))
    if (!message) throw new AppError('REPORT_EMPTY', 'AI 没有返回提交信息')
    return { source: 'ai', message }
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    if (error.code === 'REPORT_CANCELLED') throw error
    const reason = error.code === 'REPORT_WRITER_FAILED'
      ? 'AI CLI 执行失败，请检查 CLI 是否能正常生成内容'
      : error.message
    if (!['REPORT_WRITER_AUTH', 'REPORT_WRITER_LIMIT', 'REPORT_WRITER_FAILED', 'REPORT_WRITER_MISSING', 'REPORT_WRITER_TIMEOUT', 'REPORT_EMPTY'].includes(error.code)) {
      throw error
    }
    const names = input.files.slice(0, 2).map(({ path }) => {
      const name = (path.split(/[\\/]/).at(-1) ?? '').replace(/[\s\u0000-\u001f]+/g, ' ').trim()
      return [...name].slice(0, 16).join('') || '文件'
    })
    const target = names.length > 0 ? names.join('、') : '文件'
    const count = input.files.length > names.length ? ` 等 ${input.files.length} 个文件` : ''
    return { source: 'local', message: `chore: 更新 ${target}${count}`, reason }
  }
}
