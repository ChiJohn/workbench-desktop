import type { TapdKind } from '../../shared/types'
import { statusTone } from './statusTone'

/** 这次流转算完成：任务的 done、结束态文案，或工作流的最终状态（例如已上线）。 */
export function closesTapd(kind: TapdKind, status: string, label: string, final: boolean): boolean {
  if (kind === 'task') return status === 'done'
  if (statusTone(label) === 'done') return true
  return final
}
