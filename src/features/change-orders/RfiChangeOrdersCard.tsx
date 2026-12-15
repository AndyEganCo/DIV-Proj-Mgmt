import { FilePen } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { Rfi } from '@/data/types'
import { ChangeOrderStatusBadge, formatUsd } from './badges'
import { useRfiChangeOrders } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

/**
 * On the RFI page: change orders priced from this RFI. When the answer has a
 * cost impact, the PM starts the CO from here and it carries the RFI number.
 */
export function RfiChangeOrdersCard({ rfi }: { rfi: Pick<Rfi, 'id' | 'projectId' | 'costImpact' | 'status'> }) {
  const { data: cos = [] } = useRfiChangeOrders(rfi.id)
  if (rfi.costImpact === 'None' && cos.length === 0) return null
  const open = cos.filter((c) => c.status !== 'void' && c.status !== 'declined')
  const ask = rfi.costImpact === 'Yes' && open.length === 0 && rfi.status !== 'Void'
  return (
    <Card className="gap-2 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-sm font-semibold">Change orders</h3>
        {!ask && rfi.status !== 'Void' && (
          <Link to={`/projects/${projectRefOf(rfi.projectId)}/change-orders?new=1&rfi=${rfi.id}`} className="text-xs font-medium text-link hover:underline">
            Start a change order
          </Link>
        )}
      </div>
      {cos.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {rfi.costImpact === 'Yes'
            ? 'This RFI has a cost impact and no change order yet.'
            : 'Cost impact is still TBD. Start a change order once the answer prices out.'}
        </p>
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
      {ask && (
        <Button variant="outline" size="sm" className="mt-1 w-fit" asChild>
          <Link to={`/projects/${projectRefOf(rfi.projectId)}/change-orders?new=1&rfi=${rfi.id}`}>
            <FilePen /> Request change order
          </Link>
        </Button>
      )}
    </Card>
  )
}
