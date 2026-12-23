import { describe, expect, it } from 'vitest'
import { buildGitGraphRows, parseGitDecorations } from '../../shared/gitGraph'

describe('gitGraph', () => {
  it('parses HEAD, local, remote, and tag decorations', () => {
    expect(parseGitDecorations('HEAD -> feat/cart, origin/main, tag: v2.4.0, main')).toEqual([
      { label: 'HEAD', kind: 'head' },
      { label: 'feat/cart', kind: 'head' },
      { label: 'origin/main', kind: 'remote' },
      { label: 'v2.4.0', kind: 'tag' },
      { label: 'main', kind: 'local' }
    ])
  })

  it('computes multi-lane fork and merge edges deterministically', () => {
    const rows = buildGitGraphRows([
      { hash: 'm1', parents: ['a1', 'b1'], refs: ['HEAD -> main'] },
      { hash: 'b1', parents: ['root'] },
      { hash: 'a1', parents: ['root'] },
      { hash: 'root', parents: [] }
    ])
    expect(rows).toHaveLength(4)
    expect(rows[0].lane).toBe(0)
    expect(rows[0].maxLanes).toBe(2)
    expect(rows[1].lane).toBe(1)
    expect(rows[2].lane).toBe(0)
    // a1 converges into root's active lane (1), so there's a cross-lane edge
    expect(rows[2].edges.some((e) => e.fromLane === 0 && e.toLane === 1 && e.kind === 'bottom')).toBe(true)
    expect(rows[3].lane).toBe(1)
  })
})