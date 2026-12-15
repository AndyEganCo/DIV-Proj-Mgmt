import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import type { Issue } from '@/data/types'
import { ChangeOrderStatusBadge, formatUsd } from './badges'
import { useIssueChangeOrders } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

/** On the issue page: change orders started from this issue, and a way to start one. */
export function IssueChangeOrdersCard({ issue }: { issue: Pick<Issue, 'id' | 'projectId'> }) {
  const { data: cos = [] } = useIssueChangeOrders(issue.id)
  return (
    <Card className="gap-2 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-sm font-semibold">Change orders</h3>
        <Link to={`/projects/${projectRefOf(issue.projectId)}/change-orders?new=1&issue=${issue.id}`} className="text-xs font-medium text-link hover:underline">
          Start a change order
        </Link>
      </div>
      {cos.length === 0 ? (
        <p className="text-xs text-muted-foreground">None yet. Start one if this adds scope or cost.</p>
      ) : (
        <ul className="grid gap-1.5">
          {cos.map((c) => (
            <li key={c.id}>
              <Link to={`/projects/${projectRefOf(c.projectId)}/change-orders/${c.id}`} className="group flex items-center gap-2 text-sm">
                <span className="font-mono text-xs text-muted-foreground">{c.number}</span>
                <span className="min-w-0 flex-1 truncate group-hover:text-link group-hover:underline">{c.title}</span>
                <ChangeOrderStatusBadge status={c.status} />
                {c.lines.length > 0 && <span className="text-xs tabular-nums">{formatUsd(c.totals.price)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
