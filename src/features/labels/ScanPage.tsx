import { ArrowLeft, ClipboardCheck, Package, Plus, Server } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { DivMark } from '@/components/DivMark'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { GearStatus, ScanKind } from '@/data/api'
import { daysPast } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { NewIssueDialog } from '@/features/issue-form/NewIssueDialog'
import { useScanView } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

const GEAR_TONE: Record<GearStatus, string> = {
  Received: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Delivered: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'In Transit': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Shipped: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Delayed: 'bg-div-red/15 text-div-red',
  Ordered: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'Not ordered': 'bg-muted text-muted-foreground',
}

function Section({ icon: Icon, title, count, children }: { icon: typeof Package; title: string; count: number; children: React.ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        <Icon className="size-4 text-div-blue-deep dark:text-div-blue" aria-hidden /> {title}
        <span className="ml-auto text-xs font-normal text-muted-foreground">{count}</span>
      </div>
      {children}
    </Card>
  )
}

/** /scan/:kind/:targetId: what a QR label on a rack or room door opens. Built for a phone. */
export function ScanPage() {
  const { kind = 'room', targetId = '' } = useParams()
  const { data, isLoading } = useScanView(kind as ScanKind, targetId)
  const [logging, setLogging] = useState(false)

  if (isLoading) return <Skeleton className="m-4 h-96 rounded-xl" />
  if (!data)
    return (
      <div className="p-6 text-center text-sm text-muted-foreground">
        This label does not match a room or rack.{' '}
        <Link to="/home" className="text-div-blue-deep underline">
          Go to My work
        </Link>
      </div>
    )

  const { project, location, rack } = data
  return (
    <div className="mx-auto min-h-dvh max-w-xl bg-background pb-24">
      <header className="flex items-center gap-3 bg-div-navy px-4 py-3 text-white">
        <Link to={`/projects/${projectRefOf(project.id)}`} aria-label="Open the project">
          <ArrowLeft className="size-5" />
        </Link>
        <DivMark className="size-6" />
        <div className="min-w-0">
          <div className="truncate text-xs text-white/70">
            {project.code} · {project.name}
          </div>
          <h1 className="truncate font-display text-lg font-bold">{rack ? `${rack.name} ${rack.description}` : location.room}</h1>
        </div>
      </header>
      <div className="grid gap-3 p-4">
        <p className="text-sm text-muted-foreground">
          {rack ? `${rack.units}U rack in ${location.room}, ` : ''}
          {location.building}, floor {location.floor}
          {!rack && data.racksHere.length > 0 && (
            <>
              {'. Racks here: '}
              {data.racksHere.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ', '}
                  <Link to={`/scan/rack/${r.id}`} className="font-medium text-div-blue-deep underline-offset-2 hover:underline dark:text-div-blue">
                    {r.name}
                  </Link>
                </span>
              ))}
            </>
          )}
        </p>

        <Section icon={Plus} title="Open issues here" count={data.openIssues.length}>
          {data.openIssues.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">Nothing open in this room. {data.closedIssues} closed.</p>
          ) : (
            <ul className="divide-y">
              {data.openIssues.map((i) => (
                <li key={i.id}>
                  <Link to={`/projects/${projectRefOf(project.id)}/issues/${i.id}`} className="block px-4 py-3 hover:bg-muted/50">
                    <div className="flex items-start gap-2">
                      <span className="pt-0.5 font-mono text-xs text-muted-foreground">{i.number}</span>
                      <span className="flex-1 text-sm font-medium">{i.title}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 pl-14">
                      <StatusBadge status={i.status} />
                      <PriorityBadge priority={i.priority} />
                      {i.dueDate && <PastDueBadge days={daysPast(i.dueDate)} />}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={ClipboardCheck} title="Checklists" count={data.checklists.length}>
          {data.checklists.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">No checklists started for this room.</p>
          ) : (
            <ul className="divide-y">
              {data.checklists.map((c) => (
                <li key={c.id}>
                  <Link to={`/projects/${projectRefOf(project.id)}/checklists/${c.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="flex-1">{c.name}</span>
                    {c.failed > 0 && <span className="text-xs font-semibold text-div-red">{c.failed} failed</span>}
                    <span className="w-10 text-right font-display font-bold tabular-nums">{c.percent}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={rack ? Server : Package} title={rack ? 'Gear in this rack' : 'Gear for this room'} count={data.gear.length}>
          {data.gear.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">No BOM lines for this spot.</p>
          ) : (
            <ul className="divide-y">
              {data.gear.map((g) => (
                <li key={g.partNumber} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-8 text-right font-mono tabular-nums text-muted-foreground">{g.qty}x</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {g.manufacturer} {g.partNumber}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {g.description}
                      {g.poNumber && ` · ${g.poNumber}`}
                    </span>
                  </span>
                  <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', GEAR_TONE[g.status])}>{g.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t bg-background/95 p-3">
        <div className="mx-auto max-w-xl">
          <Button className="w-full" size="lg" onClick={() => setLogging(true)}>
            <Plus /> Log an issue {rack ? `on ${rack.name}` : `in ${location.room}`}
          </Button>
        </div>
      </div>
      <NewIssueDialog
        open={logging}
        onOpenChange={setLogging}
        projectId={project.id}
        initial={{ locationId: location.id, description: rack ? `At rack ${rack.name} (${rack.description}).` : '' }}
      />
    </div>
  )
}
