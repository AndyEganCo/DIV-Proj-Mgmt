import { useQuery } from '@tanstack/react-query'
import { FileText, PenLine } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { getPortalCloseout, signCloseoutAsClient, type CloseoutSignTarget } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { usePortalAction } from '../hooks'
import { Bar, Empty, Section, shortDate, Tag } from './parts'

/** Type your name to sign. Used for training sign off and final acceptance. */
function SignBox({ projectId, target, label, onDone }: { projectId: string; target: CloseoutSignTarget; label: string; onDone?: () => void }) {
  const [name, setName] = useState('')
  const sign = usePortalAction(signCloseoutAsClient)
  const id = `sign-${target.kind === 'final' ? 'final' : target.sessionId}`
  return (
    <form
      className="mt-2 grid gap-2 rounded-lg bg-div-orange/10 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        sign.mutate([projectId, target, name], {
          onSuccess: () => {
            toast.success('Signed. Your project manager has a copy.')
            setName('')
            onDone?.()
          },
        })
      }}
    >
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Type your full name" className="bg-card" />
        <Button type="submit" size="sm" className="shrink-0 sm:h-9" disabled={!name.trim() || sign.isPending}>
          <PenLine /> Sign
        </Button>
      </div>
    </form>
  )
}

/** Punch, training sign offs, the turnover package and final acceptance, in the owner's words. */
export function CloseoutTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['portal', 'closeout', projectId], queryFn: () => getPortalCloseout(projectId), retry: false })
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const fa = data.finalAcceptance
  const punchTotal = data.punch.open + data.punch.closed
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Turnover" action={data.closedAt ? <Tag tone="done">Closed {shortDate(data.closedAt)}</Tag> : undefined}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="font-display text-3xl font-bold tabular-nums">{data.percent}%</div>
              <div className="text-xs text-muted-foreground">
                {data.stepsDone} of {data.stepsTotal} closeout steps done
              </div>
            </div>
            <div className="text-right text-sm">
              <div className="font-medium tabular-nums">
                {data.punch.closed} of {punchTotal} punch items done
              </div>
              <div className="text-xs text-muted-foreground">{data.punch.open} still open</div>
            </div>
          </div>
          <Bar value={data.percent} />
        </Section>
        <Section title="Training sessions" count={data.training.length}>
          {data.training.length === 0 ? (
            <Empty>Training is scheduled near the end of commissioning. Each session is recorded and lands under Training.</Empty>
          ) : (
            <ul className="grid gap-2">
              {data.training.map((t) => (
                <li key={t.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{t.title}</span>
                    {t.signedAt ? <Tag tone="done">Signed by {t.signedName}</Tag> : t.waitingOnYou ? <Tag tone="waiting">Needs your signature</Tag> : <Tag tone="muted">Planned</Tag>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t.system}, {formatDate(t.date)}, {t.hours} hours with {t.trainerName}
                  </div>
                  {t.waitingOnYou && <SignBox projectId={projectId} target={{ kind: 'training', sessionId: t.id }} label="Sign that your team received this training" />}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Final acceptance">
          {fa.signedAt ? (
            <p className="text-sm">
              Signed by <span className="font-medium">{fa.signedName}</span> on {formatDate(fa.signedAt.slice(0, 10))}
              {fa.exceptions > 0 && `, with ${fa.exceptions} punch items to finish`}.
            </p>
          ) : fa.waitingOnYou ? (
            <>
              <p className="text-sm text-muted-foreground">
                Your project manager asked you to accept the systems.
                {fa.exceptions > 0 && ` ${fa.exceptions} open punch items stay on the list and we finish them after you sign.`}
              </p>
              <SignBox projectId={projectId} target={{ kind: 'final' }} label="Accept the installed systems" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Once the punch list is walked and training is done, your project manager asks you to accept the systems here.</p>
          )}
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Closeout package">
          <ul className="grid gap-2">
            {data.package.map((p) => (
              <li key={p.key} className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
                  <FileText className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{p.label}</div>
                  <div className="truncate text-xs text-muted-foreground">{p.status === 'Ready' ? `${p.fileName ?? ''} ${p.sentAt ? `, sent ${shortDate(p.sentAt)}` : ''}` : 'Comes with closeout'}</div>
                </div>
                <Tag tone={p.status === 'Ready' ? 'done' : 'muted'}>{p.status}</Tag>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Warranty">
          {data.warranty.systems === 0 ? (
            <Empty>Warranty details are added at closeout.</Empty>
          ) : (
            <p className="text-sm">
              {data.warranty.systems} warranties start {data.warranty.starts ? formatDate(data.warranty.starts) : 'at substantial completion'}. The first runs to{' '}
              {data.warranty.firstEnd ? formatDate(data.warranty.firstEnd) : 'a date set at closeout'}. Details and service requests are under Service.
            </p>
          )}
        </Section>
      </div>
    </div>
  )
}
