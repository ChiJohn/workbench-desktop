import { describe, expect, it } from 'vitest'
import { formatDiffNotes, pairDiff } from '../../shared/pairDiff'

describe('pairDiff', () => {
  it('aligns a changed line beside the old line', () => {
    const text = [
      'diff --git a/a.txt b/a.txt',
      '--- a/a.txt',
      '+++ b/a.txt',
      '@@ -1,3 +1,3 @@',
      ' line',
      '-old',
      '+new',
      ' same'
    ].join('\n')
    expect(pairDiff(text).rows).toEqual([
      { kind: 'file', text: 'a.txt' },
      { kind: 'hunk', text: '@@ -1,3 +1,3 @@' },
      { kind: 'context', leftNo: 1, rightNo: 1, left: 'line', right: 'line' },
      { kind: 'change', leftNo: 2, rightNo: 2, left: 'old', right: 'new' },
      { kind: 'context', leftNo: 3, rightNo: 3, left: 'same', right: 'same' }
    ])
  })

  it('keeps an inserted line on the right only', () => {
    const text = ['@@ -1 +1,2 @@', ' keep', '+added'].join('\n')
    expect(pairDiff(text).rows.filter((row) => row.kind !== 'hunk')).toEqual([
      { kind: 'context', leftNo: 1, rightNo: 1, left: 'keep', right: 'keep' },
      { kind: 'add', rightNo: 2, right: 'added' }
    ])
  })

  it('reports a binary diff without inventing rows', () => {
    expect(pairDiff('Binary files a/pic.png and b/pic.png differ').binary).toBe(true)
  })

  it('formats inline diff notes grouped by file and line', () => {
    const out = formatDiffNotes([
      { id: '1', file: 'src/a.ts', side: 'right', line: 12, code: 'const x = 1', comment: '改成常量' },
      { id: '2', file: 'src/a.ts', side: 'left', line: 4, code: 'oldCall()', comment: '不要删掉兼容逻辑' },
      { id: '3', file: 'src/b.ts', side: 'right', line: 1, code: '', comment: '补注释' }
    ])
    expect(out).toBe([
      '审查批注：',
      '- src/a.ts',
      '  - L4 [旧]：不要删掉兼容逻辑（`oldCall()`）',
      '  - L12 [新]：改成常量（`const x = 1`）',
      '- src/b.ts',
      '  - L1 [新]：补注释'
    ].join('\n'))
    expect(formatDiffNotes([])).toBe('')
  })
})
