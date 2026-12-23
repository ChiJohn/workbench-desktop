export interface GraphRefBadge {
  label: string
  kind: 'head' | 'local' | 'remote' | 'tag'
}

export interface GraphEdge {
  fromLane: number
  toLane: number
  colorIndex: number
  /** top: 上半段连入当前节点; bottom: 从当前节点连出; pass: 贯穿整行; merge: 从上方侧支并入当前节点 */
  kind: 'top' | 'bottom' | 'pass' | 'merge'
}

export interface GraphRow {
  hash: string
  lane: number
  colorIndex: number
  maxLanes: number
  refs: GraphRefBadge[]
  edges: GraphEdge[]
}

export function parseGitDecorations(raw?: string): GraphRefBadge[] {
  if (!raw?.trim()) return []
  const badges: GraphRefBadge[] = []
  for (const part of raw.split(',')) {
    const item = part.trim()
    if (!item) continue
    if (item.startsWith('HEAD -> ')) {
      badges.push({ label: 'HEAD', kind: 'head' })
      badges.push({ label: item.slice(8).trim(), kind: 'head' })
    } else if (item === 'HEAD') {
      badges.push({ label: 'HEAD', kind: 'head' })
    } else if (item.startsWith('tag: ')) {
      badges.push({ label: item.slice(5).trim(), kind: 'tag' })
    } else if (item.includes('/')) {
      badges.push({ label: item, kind: 'remote' })
    } else {
      badges.push({ label: item, kind: 'local' })
    }
  }
  return badges
}

/**
 * 计算线性提交列表对应的紧凑 Git Graph 泳道。
 * 零依赖纯函数，输入需按 git log --topo-order / 时间倒序排列。
 */
export function buildGitGraphRows(
  commits: ReadonlyArray<{ hash: string; parents?: string[]; refs?: string[] }>
): GraphRow[] {
  const lanes: (string | null)[] = []
  const laneColors: number[] = []
  let nextColor = 0
  const allocColor = () => nextColor++ % 6

  const rows: GraphRow[] = []

  for (const commit of commits) {
    const edges: GraphEdge[] = []
    let lane = lanes.indexOf(commit.hash)
    const incomingLanes: number[] = []

    if (lane === -1) {
      lane = lanes.findIndex((h) => h === null)
      if (lane === -1) {
        lane = lanes.length
        lanes.push(commit.hash)
        laneColors.push(allocColor())
      } else {
        lanes[lane] = commit.hash
        laneColors[lane] = allocColor()
      }
    } else {
      for (let i = 0; i < lanes.length; i++) {
        if (lanes[i] === commit.hash) incomingLanes.push(i)
      }
      // Keep the leftmost lane as the primary dot position.
      lane = incomingLanes[0]
      for (const idx of incomingLanes) {
        if (idx === lane) {
          edges.push({ fromLane: idx, toLane: lane, colorIndex: laneColors[idx], kind: 'top' })
        } else {
          edges.push({ fromLane: idx, toLane: lane, colorIndex: laneColors[idx], kind: 'merge' })
          lanes[idx] = null
        }
      }
    }

    const dotColor = laneColors[lane]
    const activeBefore = lanes.length

    for (let i = 0; i < lanes.length; i++) {
      if (i === lane || lanes[i] === null) continue
      if (incomingLanes.includes(i)) continue
      edges.push({ fromLane: i, toLane: i, colorIndex: laneColors[i], kind: 'pass' })
    }

    const parents = (commit.parents ?? []).filter(Boolean)
    if (parents.length === 0) {
      lanes[lane] = null
    } else {
      const [firstParent, ...extraParents] = parents
      const existingFirst = lanes.indexOf(firstParent)
      if (existingFirst !== -1 && existingFirst !== lane) {
        edges.push({ fromLane: lane, toLane: existingFirst, colorIndex: dotColor, kind: 'bottom' })
        lanes[lane] = null
      } else {
        lanes[lane] = firstParent
        edges.push({ fromLane: lane, toLane: lane, colorIndex: dotColor, kind: 'bottom' })
      }
      for (const parent of extraParents) {
        const existing = lanes.indexOf(parent)
        if (existing !== -1) {
          edges.push({ fromLane: lane, toLane: existing, colorIndex: laneColors[existing], kind: 'bottom' })
        } else {
          let free = lanes.findIndex((h) => h === null)
          if (free === -1) {
            free = lanes.length
            lanes.push(parent)
            laneColors.push(allocColor())
          } else {
            lanes[free] = parent
            laneColors[free] = allocColor()
          }
          edges.push({ fromLane: lane, toLane: free, colorIndex: laneColors[free], kind: 'bottom' })
        }
      }
    }

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
      lanes.pop()
      laneColors.pop()
    }

    const maxLanes = Math.max(activeBefore, lanes.length, lane + 1)
    const refs = (commit.refs ?? []).flatMap((r) => parseGitDecorations(r))
    rows.push({
      hash: commit.hash,
      lane,
      colorIndex: dotColor,
      maxLanes,
      refs,
      edges
    })
  }

  return rows
}