import { describe, expect, it } from 'vitest'
import { AppError } from '../result'
import { buildCommitPrompt, cleanCommitMessage, suggestCommitMessage } from './commitPrompt'

describe('commitPrompt', () => {
  it('builds prompt with files, recent subjects and diff', () => {
    const prompt = buildCommitPrompt({
      files: [{ code: ' M', path: 'src/App.tsx' }],
      diff: '+const a = 1',
      recentSubjects: ['feat: 增加构建记录']
    })
    expect(prompt).toContain('M src/App.tsx')
    expect(prompt).toContain('feat: 增加构建记录')
    expect(prompt).toContain('+const a = 1')
  })

  it('cleans markdown fences and prefixes from model output', () => {
    expect(cleanCommitMessage('```text\nfeat: 支持 AI 生成提交信息\n```')).toBe('feat: 支持 AI 生成提交信息')
    expect(cleanCommitMessage('提交信息：fix: 修复子目录仓库 diff 预览为空')).toBe('fix: 修复子目录仓库 diff 预览为空')
  })

  it('keeps the AI result when generation succeeds', async () => {
    const material = { files: [{ code: ' M', path: 'src/App.tsx' }], diff: '' }
    await expect(suggestCommitMessage(material, async () => '提交信息：fix: 修复按钮文案'))
      .resolves.toEqual({ source: 'ai', message: 'fix: 修复按钮文案' })
  })

  it('returns an editable local draft with a clear reason when AI times out', async () => {
    const material = { files: [{ code: ' M', path: 'src/App.tsx' }], diff: 'not included in the draft' }
    const result = await suggestCommitMessage(material, async () => {
      throw new AppError('REPORT_WRITER_TIMEOUT', 'Codex 等待模型响应超时')
    })
    expect(result).toEqual({ source: 'local', message: 'chore: 更新 App.tsx', reason: 'Codex 等待模型响应超时' })
  })

  it('does not turn a concurrent request into a local draft', async () => {
    const material = { files: [{ code: ' M', path: 'src/App.tsx' }], diff: '' }
    await expect(suggestCommitMessage(material, async () => {
      throw new AppError('REPORT_WRITER_BUSY', '正在生成提交信息')
    })).rejects.toMatchObject({ code: 'REPORT_WRITER_BUSY' })
  })

  it('strips cursor auto-route banner and trailing punctuation like Orca', () => {
    expect(cleanCommitMessage('> Auto routed to muse-ember\nfeat: 优化提交面板。')).toBe('feat: 优化提交面板')
    expect(cleanCommitMessage('fix: 修复路径解析.\n\n- 支持 Windows 盘符')).toBe('fix: 修复路径解析\n\n- 支持 Windows 盘符')
  })

  it('rethrows cancellation and falls back with reason on quota limits', async () => {
    const material = { files: [{ code: ' M', path: 'src/App.tsx' }], diff: '' }
    await expect(suggestCommitMessage(material, async () => {
      throw new AppError('REPORT_CANCELLED', '已取消生成')
    })).rejects.toMatchObject({ code: 'REPORT_CANCELLED' })

    await expect(suggestCommitMessage(material, async () => {
      throw new AppError('REPORT_WRITER_LIMIT', 'Codex 已达用量或频率上限，请稍后再试或切换其他 CLI')
    })).resolves.toEqual({
      source: 'local',
      message: 'chore: 更新 App.tsx',
      reason: 'Codex 已达用量或频率上限，请稍后再试或切换其他 CLI'
    })
  })
})
