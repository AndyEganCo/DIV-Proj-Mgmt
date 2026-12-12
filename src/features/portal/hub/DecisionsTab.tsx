import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { answerPortalRfi, type PortalRfi } from '@/data/api'
import { cn } from '@/lib/utils'
import { PortalChangeOrdersCard } from '@/features/change-orders/PortalChangeOrderPage'
import { usePortalAction, usePortalDecisions, usePortalOverview } from '../hooks'
import { WaitingList } from './OverviewTab'
import { Empty, Section, shortDate, Tag } from './parts'

function RfiCard({ rfi }: { rfi: PortalRfi }) {
  const [text, setText] = useState('')
  const answer = usePortalAction(answerPortalRfi)
  return (
    <li id={rfi.id} className={cn('scroll-mt-24 rounded-lg border p-3', rfi.waitingOnYou && 'border-div-orange/50')}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-muted-foreground">{rfi.number}</span>
        {rfi.waitingOnYou ? (
          <Tag tone="waiting">Waiting on you</Tag>
        ) : rfi.status === 'Open' ? (
          <Tag tone="muted">With {rfi.ballInCourtName}</Tag>
        ) : (
          <Tag tone="done">{rfi.status}</Tag>
        )}
        {rfi.daysPastDue > 0 ? <Tag tone="late">{rfi.daysPastDue}d past due</Tag> : rfi.dueDate && rfi.status === 'Open' && <span className="text-muted-foreground">Due {shortDate(rfi.dueDate)}</span>}
      </div>
      <div className="mt-1 font-medium">{rfi.subject}</div>
      <p className="mt-1 text-sm leading-relaxed">{rfi.question}</p>
      {rfi.proposal && (
        <p className="mt-2 rounded-md bg-muted/60 px-3 py-2 text-sm">
          <span className="font-medium">What we suggest:</span> {rfi.proposal}
        </p>
      )}
      {rfi.answer && (
        <p className="mt-2 rounded-md bg-div-capri/10 px-3 py-2 text-sm">
          <span className="font-medium">Answer from {rfi.answer.byName}, {shortDate(rfi.answer.at)}:</span> {rfi.answer.body}
        </p>
      )}
      {rfi.waitingOnYou && (
        <form
          className="mt-3 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            answer.mutate([rfi.id, text], {
              onSuccess: () => {
                toast.success(`${rfi.number} answered. Your team has been told.`)
                setText('')
              },
            })
          }}
        >
          <label htmlFor={`answer-${rfi.id}`} className="text-sm font-medium">
            Your answer
          </label>
          <Textarea id={`answer-${rfi.id}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Yes, go with what you suggest" className="min-h-20" />
          <div className="flex flex-wrap gap-2">
            {rfi.proposal && (
              <Button type="button" variant="outline" size="sm" onClick={() => setText('Agreed. Go ahead with what you suggest.')}>
                Agree with the suggestion
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!text.trim() || answer.isPending}>
              Send answer
            </Button>
          </div>
        </form>
      )}
    </li>
  )
}

/** Everything the owner decides: sign offs, change orders, questions and submittal status. */
export function DecisionsTab({ projectId }: { projectId: string }) {
  const overview = usePortalOverview(projectId)
  const { data, isLoading } = usePortalDecisions(projectId)

  // Deep links like ?tab=decisions#rfi-id scroll to the RFI once it renders
  useEffect(() => {
    if (!data || !window.location.hash) return
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [data])

  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const open = data.rfis.filter((r) => r.status === 'Open')
  const done = data.rfis.filter((r) => r.status !== 'Open')
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Waiting on you" count={overview.data?.waiting.length}>
          <WaitingList items={overview.data?.waiting ?? []} />
        </Section>
        <Section title="Questions for the design team" count={data.rfis.length}>
          <p className="-mt-1 text-xs text-muted-foreground">RFIs we sent to you, your architect or engineer. Answer the ones marked for you right here.</p>
          {data.rfis.length === 0 ? (
            <Empty>No questions shared yet.</Empty>
          ) : (
            <ul className="grid gap-2">
              {[...open, ...done].map((r) => (
                <RfiCard key={r.id} rfi={r} />
              ))}
            </ul>
          )}
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <PortalChangeOrdersCard projectId={projectId} />
        <Section title="Submittals" count={data.submittals.length}>
          <p className="-mt-1 text-xs text-muted-foreground">Product data and shop drawings your architect reviews before we order.</p>
          <ul className="grid divide-y">
            {data.submittals.map((s) => (
              <li key={s.id} className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{s.number}</span>
                  <Tag tone={s.status === 'Closed' ? 'done' : s.status === 'Returned' ? 'waiting' : 'muted'}>{s.action ?? s.status}</Tag>
                </div>
                <div className="mt-0.5 text-sm font-medium">{s.title}</div>
                <div className="text-xs text-muted-foreground">
                  Reviewer {s.reviewerName}
                  {s.requiredOnSite && `, needed on site ${shortDate(s.requiredOnSite)}`}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}
