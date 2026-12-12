import { Phone } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { requestPortalService } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { usePortalAction, usePortalService } from '../hooks'
import { Empty, Section, shortDate, Tag } from './parts'

function RequestForm({ projectId, systems }: { projectId: string; systems: string[] }) {
  const [title, setTitle] = useState('')
  const [system, setSystem] = useState('')
  const [details, setDetails] = useState('')
  const [urgent, setUrgent] = useState(false)
  const send = usePortalAction(requestPortalService)
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate([projectId, { title, system, details, urgent }], {
          onSuccess: (r) => {
            toast.success(`${r.number} logged. ${urgent ? 'The on call tech has been paged.' : 'Your team will call to schedule a visit.'}`)
            setTitle('')
            setDetails('')
            setUrgent(false)
          },
        })
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="svc-title">What is not working?</Label>
        <Input id="svc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Left projector will not turn on" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="svc-system">System</Label>
        <NativeSelect id="svc-system" value={system} onChange={(e) => setSystem(e.target.value)} className="w-full">
          <option value="">Not sure</option>
          {systems.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="svc-details">Details</Label>
        <Textarea id="svc-details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder="When it started, which room, what you already tried" className="min-h-20" />
      </div>
      <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
        <Switch checked={urgent} onCheckedChange={setUrgent} aria-label="System down for a service or event" />
        <span>
          <span className="font-medium">System down for a service or event</span>
          <span className="block text-xs text-muted-foreground">Pages the on call tech now instead of scheduling a visit.</span>
        </span>
      </label>
      <Button type="submit" disabled={!title.trim() || send.isPending}>
        Send to Diversified service
      </Button>
    </form>
  )
}

/** Warranty coverage, service requests and the service line. */
export function ServiceTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalService(projectId)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Your requests" count={data.tickets.length}>
          {data.tickets.length === 0 ? (
            <Empty>No service requests yet.</Empty>
          ) : (
            <ul className="grid divide-y">
              {data.tickets.map((t) => (
                <li key={t.id} className="py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-muted-foreground">{t.number}</span>
                    <Tag tone={t.status === 'Resolved' ? 'done' : t.status === 'Scheduled' ? 'info' : 'waiting'}>{t.status}</Tag>
                    {t.inWarranty && <Tag tone="muted">In warranty</Tag>}
                  </div>
                  <div className="mt-1 text-sm font-medium">{t.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {t.system}, opened {shortDate(t.openedAt)}
                    {t.scheduledFor && `, visit ${shortDate(t.scheduledFor)}`}
                    {t.resolvedAt && `, fixed ${shortDate(t.resolvedAt)}`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Warranty">
          {data.warranties.length === 0 ? (
            <Empty>Warranty details are added at closeout.</Empty>
          ) : (
            <ul className="grid divide-y">
              {data.warranties.map((w) => (
                <li key={w.id} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{w.system}</span>
                    <Tag tone={w.state === 'Active' ? 'done' : w.state === 'Expiring' ? 'waiting' : w.state === 'Expired' ? 'late' : 'muted'}>
                      {w.state === 'Not started' ? `Starts ${shortDate(w.start)}` : w.state}
                    </Tag>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {w.coverage}, {w.provider}, through {formatDate(w.end)}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{w.terms}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Section title="Report a problem">
          <RequestForm projectId={projectId} systems={data.systems} />
        </Section>
        <Section title="Service line">
          <a href={`tel:${data.serviceLine.phone}`} className="inline-flex items-center gap-2 font-display text-lg font-bold text-link hover:underline">
            <Phone className="size-4" /> {data.serviceLine.phone}
          </a>
          <p className="text-xs text-muted-foreground">{data.serviceLine.hours}</p>
          <a href={`mailto:${data.serviceLine.email}`} className="text-sm text-link hover:underline">
            {data.serviceLine.email}
          </a>
        </Section>
      </div>
    </div>
  )
}
