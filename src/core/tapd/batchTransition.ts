import type { TapdBatchChoice, TapdTransition } from '../../shared/types'

/** 按状态名合并可流转的单。必填字段拦下的流转不出现；同一张单同一个状态名只留第一条。 */
export function batchTransitionChoices(groups: { key: string; transitions: TapdTransition[] }[]): TapdBatchChoice[] {
  const byLabel = new Map<string, { key: string; to: string }[]>()
  for (const group of groups) {
    const seen = new Set<string>()
    for (const transition of group.transitions) {
      if (transition.blockedBy.length || seen.has(transition.label)) continue
      seen.add(transition.label)
      const targets = byLabel.get(transition.label) ?? []
      targets.push({ key: group.key, to: transition.to })
      byLabel.set(transition.label, targets)
    }
  }
  return [...byLabel.entries()]
    .map(([label, targets]) => ({ label, targets }))
    .sort((a, b) => b.targets.length - a.targets.length || a.label.localeCompare(b.label, 'zh'))
}
