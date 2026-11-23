import type { MulticaIssue } from '../../../shared/types'
import { localTime } from '../format'

export const ISSUE_STATUS_LABELS: Record<string, string> = {
  backlog: '待规划',
  todo: '待办',
  in_progress: '进行中',
  in_review: '审核中',
  blocked: '阻塞',
  done: '已完成',
  cancelled: '已取消'
}

export function IssueRow({ issue, selected, onClick }: { issue: MulticaIssue; selected?: boolean; onClick(): void }) {
  return (
    <div className={`issue-row${selected ? ' selected' : ''}`} onClick={onClick}>
      <div className="issue-row-head">
        <span className="mono muted">{issue.identifier}</span>
        <span className="issue-title" title={issue.title}>
          {issue.title}
        </span>
      </div>
      <div className="issue-row-meta muted">
        <span>{issue.assigneeName ?? '未指派'}</span>
        {issue.projectTitle && <span>{issue.projectTitle}</span>}
        <span className="spacer" />
        <span className="mono">{localTime(issue.updatedAt)}</span>
      </div>
    </div>
  )
}
