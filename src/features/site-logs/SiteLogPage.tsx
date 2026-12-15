import { ChevronLeft, ChevronRight, Minus, Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { crewHours, delayHours, DIV_COMPANY, signOffProblems, type SiteLogPatch, type SiteLogView } from '@/data/api'
import { DELAY_CAUSES, SITE_WEATHER, type DeliveryCondition, type SiteLog } from '@/data/types'
import { PhotoInput } from '@/features/issue-photos/PhotoInput'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useAddSiteLogPhotos, useDeleteSiteLog, useSignSiteLog, useSiteLog, useUpdateSiteLog } from './hooks'
import { LogStatusBadge, LostHours } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

let rowSeq = 0
const rowId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(rowSeq++).toString(36)}`

const CONDITIONS: DeliveryCondition[] = ['Good', 'Damaged', 'Short']

/** /projects/:projectId/logs/:logId: write the day's log on a phone, or read a signed one */
export function SiteLogPage() {
  const { logId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data: view, isLoading } = useSiteLog(logId)
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!view) return <p className="text-sm text-muted-foreground">This log was not found.</p>
  const { log } = view
  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link to={`/projects/${projectRefOf(projectId)}/logs`} className="text-sm text-div-blue-deep hover:underline dark:text-div-blue">
          Daily logs
        </Link>
        <div className="ml-auto flex gap-1">
          <Button variant="outline" size="icon-sm" asChild disabled={!view.prevId} aria-label="Previous log">
            {view.prevId ? (
              <Link to={`/projects/${projectRefOf(projectId)}/logs/${view.prevId}`}>
                <ChevronLeft />
              </Link>
            ) : (
              <span aria-disabled>
                <ChevronLeft />
              </span>
            )}
          </Button>
          <Button variant="outline" size="icon-sm" asChild aria-label="Next log">
            {view.nextId ? (
              <Link to={`/projects/${projectRefOf(projectId)}/logs/${view.nextId}`}>
                <ChevronRight />
              </Link>
            ) : (
              <span aria-disabled>
                <ChevronRight />
              </span>
            )}
          </Button>
        </div>
      </div>
      <div>
        <h2 className="font-display text-lg font-semibold">Daily log, {formatDate(log.date, 'EEEE, MMM d')}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <LogStatusBadge status={log.status} />
          <LostHours hours={delayHours(log)} />
          <span>
            {log.status === 'signed' && log.signedAt
              ? `Signed by ${view.signedByName} at ${formatDate(log.signedAt, 'h:mm a, MMM d')}`
              : `Started by ${view.authorName}. Goes to ${view.project.pmName} when signed.`}
          </span>
        </div>
      </div>
      {view.canEdit ? <SiteLogEditor key={log.id} view={view} /> : <SiteLogRead view={view} />}
    </div>
  )
}

type Draft = Required<Omit<SiteLogPatch, 'photos'>>

const draftOf = (log: SiteLog): Draft =>
  structuredClone({
    weather: log.weather,
    crew: log.crew,
    work: log.work,
    delays: log.delays,
    deliveries: log.deliveries,
    safety: log.safety,
    notes: log.notes,
  })

function SiteLogEditor({ view }: { view: SiteLogView }) {
  const { log } = view
  const [d, setD] = useState<Draft>(() => draftOf(log))
  const [problems, setProblems] = useState<string[]>([])
  const update = useUpdateSiteLog()
  const sign = useSignSiteLog()
  const remove = useDeleteSiteLog()
  const addPhotos = useAddSiteLogPhotos()
  const navigate = useNavigate()
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }))
  const back = `/projects/${projectRefOf(log.projectId)}/logs`

  const unusedCrew = view.crewOptions.filter((c) => !d.crew.some((x) => x.userId === c.userId))
  const unusedDeliveries = view.deliveryOptions.filter((o) => !d.deliveries.some((x) => x.shipmentId === o.shipmentId))
  const areaNames = view.areas.map((a) => a.name)

  async function save() {
    await update.mutateAsync({ id: log.id, patch: d })
    toast('Draft saved')
  }

  async function doSign() {
    const found = signOffProblems({
      ...d,
      crew: d.crew.filter((c) => c.name.trim()),
      work: d.work.filter((w) => w.area.trim() || w.description.trim()),
    })
    setProblems(found)
    if (found.length) return
    try {
      await sign.mutateAsync({ id: log.id, patch: d })
      toast.success(`Log signed and sent to ${view.project.pmName}`)
      navigate(back)
    } catch (e) {
      setProblems([e instanceof Error ? e.message : 'Could not sign the log'])
    }
  }

  return (
    <>
      <Section title="Weather">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Weather">
          {SITE_WEATHER.map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={d.weather === w}
              onClick={() => set('weather', d.weather === w ? '' : w)}
              className={cn(
                'h-10 rounded-lg border px-3 text-sm',
                d.weather === w ? 'border-div-blue bg-div-blue/10 font-medium text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground',
              )}
            >
              {w}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Crew on site" aside={`${d.crew.length} people, ${crewHours(d)} h`}>
        <ul className="divide-y">
          {d.crew.map((c, i) => (
            <li key={c.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                {c.userId ? (
                  <>
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="text-xs text-muted-foreground">{c.company}</div>
                  </>
                ) : (
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    <Input
                      aria-label="Name"
                      placeholder="Name"
                      value={c.name}
                      className="h-10"
                      onChange={(e) =>
                        set(
                          'crew',
                          d.crew.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      aria-label="Company"
                      placeholder="Company"
                      value={c.company}
                      className="h-10"
                      onChange={(e) =>
                        set(
                          'crew',
                          d.crew.map((x, j) => (j === i ? { ...x, company: e.target.value } : x)),
                        )
                      }
                    />
                  </div>
                )}
              </div>
              <Stepper
                label={`Hours for ${c.name || 'this person'}`}
                value={c.hours}
                onChange={(hours) =>
                  set(
                    'crew',
                    d.crew.map((x, j) => (j === i ? { ...x, hours } : x)),
                  )
                }
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${c.name || 'person'}`}
                onClick={() =>
                  set(
                    'crew',
                    d.crew.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          {unusedCrew.map((c) => (
            <Button key={c.userId} variant="outline" size="sm" onClick={() => set('crew', [...d.crew, { ...c, id: rowId('c') }])}>
              <Plus /> {c.name}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => set('crew', [...d.crew, { id: rowId('c'), userId: null, name: '', company: '', hours: 8 }])}
          >
            <Plus /> Sub or other
          </Button>
        </div>
      </Section>

      <Section title="Work completed" aside="By room or system">
        <div className="space-y-3">
          {d.work.map((w, i) => (
            <div key={w.id} className="space-y-1.5 rounded-lg border p-2.5">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 [&>[data-slot=search-select]]:w-full">
                  <SearchSelect
                    aria-label="Room or system"
                    className="h-10"
                    value={w.area}
                    onChange={(e) => {
                      const area = view.areas.find((a) => a.name === e.target.value)
                      set(
                        'work',
                        d.work.map((x, j) => (j === i ? { ...x, area: e.target.value, locationId: area?.locationId ?? null } : x)),
                      )
                    }}
                  >
                    <SearchSelectOption value="">Room or system</SearchSelectOption>
                    {!areaNames.includes(w.area) && w.area && <SearchSelectOption value={w.area}>{w.area}</SearchSelectOption>}
                    {view.areas.map((a) => (
                      <SearchSelectOption key={a.name} value={a.name}>
                        {a.name}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove work"
                  onClick={() =>
                    set(
                      'work',
                      d.work.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              <Textarea
                aria-label="What got done"
                placeholder="What got done"
                rows={2}
                value={w.description}
                onChange={(e) =>
                  set(
                    'work',
                    d.work.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)),
                  )
                }
              />
            </div>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => set('work', [...d.work, { id: rowId('w'), area: '', locationId: null, description: '' }])}
        >
          <Plus /> Add work
        </Button>
      </Section>

      <Section title="Delays" aside={delayHours(d) ? `${delayHours(d)} h lost` : 'None'}>
        <div className="space-y-3">
          {d.delays.map((x, i) => (
            <div key={x.id} className="space-y-1.5 rounded-lg border p-2.5">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 [&>[data-slot=search-select]]:w-full">
                  <SearchSelect
                    aria-label="Cause"
                    className="h-10"
                    value={x.cause}
                    onChange={(e) =>
                      set(
                        'delays',
                        d.delays.map((y, j) => (j === i ? { ...y, cause: e.target.value as typeof x.cause } : y)),
                      )
                    }
                  >
                    {DELAY_CAUSES.map((c) => (
                      <SearchSelectOption key={c} value={c}>
                        {c}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove delay"
                  onClick={() =>
                    set(
                      'delays',
                      d.delays.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">Crew hours lost</span>
                <Stepper
                  label="Crew hours lost"
                  value={x.hoursLost}
                  onChange={(hoursLost) =>
                    set(
                      'delays',
                      d.delays.map((y, j) => (j === i ? { ...y, hoursLost } : y)),
                    )
                  }
                />
              </div>
              <Textarea
                aria-label="What happened"
                placeholder="What happened and what the crew did instead"
                rows={2}
                value={x.description}
                onChange={(e) =>
                  set(
                    'delays',
                    d.delays.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)),
                  )
                }
              />
            </div>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => set('delays', [...d.delays, { id: rowId('d'), cause: DELAY_CAUSES[0], hoursLost: 2, description: '' }])}
        >
          <Plus /> Add delay
        </Button>
      </Section>

      <Section title="Deliveries received">
        {unusedDeliveries.length > 0 && (
          <div className="mb-3 space-y-2">
            <div className="text-xs font-medium text-muted-foreground">Expected around today</div>
            {unusedDeliveries.map((o) => (
              <div key={o.shipmentId} className="flex items-center gap-2 rounded-lg border border-dashed p-2.5">
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-medium">
                    {o.poNumber} · {o.vendor}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {o.status}
                    {o.carrier ? ` via ${o.carrier}` : ''}. {o.description}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Log ${o.poNumber} as delivered`}
                  onClick={() =>
                    set('deliveries', [
                      ...d.deliveries,
                      { id: rowId('dl'), shipmentId: o.shipmentId, poNumber: o.poNumber, description: o.description, condition: 'Good', note: '' },
                    ])
                  }
                >
                  <Plus /> Arrived
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="space-y-3">
          {d.deliveries.map((x, i) => (
            <div key={x.id} className="space-y-2 rounded-lg border p-2.5">
              <div className="flex items-center gap-2">
                {x.shipmentId ? (
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="font-medium">{x.poNumber}</div>
                    <div className="truncate text-xs text-muted-foreground">{x.description}</div>
                  </div>
                ) : (
                  <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-[8rem_1fr]">
                    <Input
                      aria-label="PO number"
                      placeholder="PO number"
                      className="h-10"
                      value={x.poNumber}
                      onChange={(e) =>
                        set(
                          'deliveries',
                          d.deliveries.map((y, j) => (j === i ? { ...y, poNumber: e.target.value } : y)),
                        )
                      }
                    />
                    <Input
                      aria-label="What arrived"
                      placeholder="What arrived"
                      className="h-10"
                      value={x.description}
                      onChange={(e) =>
                        set(
                          'deliveries',
                          d.deliveries.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)),
                        )
                      }
                    />
                  </div>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove delivery"
                  onClick={() =>
                    set(
                      'deliveries',
                      d.deliveries.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              <div className="inline-flex rounded-lg border p-0.5" role="radiogroup" aria-label={`Condition of ${x.poNumber || 'delivery'}`}>
                {CONDITIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={x.condition === c}
                    onClick={() =>
                      set(
                        'deliveries',
                        d.deliveries.map((y, j) => (j === i ? { ...y, condition: c } : y)),
                      )
                    }
                    className={cn(
                      'rounded-md px-3 py-1.5 text-sm',
                      x.condition === c ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <Input
                aria-label="Delivery note"
                placeholder={x.condition === 'Good' ? 'Note (optional)' : 'What is damaged or missing'}
                className="h-10"
                value={x.note}
                onChange={(e) =>
                  set(
                    'deliveries',
                    d.deliveries.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)),
                  )
                }
              />
            </div>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() =>
            set('deliveries', [...d.deliveries, { id: rowId('dl'), shipmentId: null, poNumber: '', description: '', condition: 'Good', note: '' }])
          }
        >
          <Plus /> Other delivery
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          Count gear in by room on the{' '}
          <Link className="text-div-blue-deep hover:underline dark:text-div-blue" to={`/projects/${projectRefOf(log.projectId)}/shipping`}>
            Shipping tab
          </Link>
          .
        </p>
      </Section>

      <Section title="Safety">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="toolbox">Toolbox talk</Label>
            <Input
              id="toolbox"
              className="h-10"
              placeholder="Topic"
              value={d.safety.toolboxTalk}
              onChange={(e) => set('safety', { ...d.safety, toolboxTalk: e.target.value })}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Label>Incidents or near misses</Label>
            <Stepper
              label="Incidents"
              step={1}
              max={20}
              value={d.safety.incidents}
              onChange={(incidents) => set('safety', { ...d.safety, incidents })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="safety-notes">Safety notes</Label>
            <Textarea id="safety-notes" rows={2} value={d.safety.notes} onChange={(e) => set('safety', { ...d.safety, notes: e.target.value })} />
          </div>
        </div>
      </Section>

      <Section title="Photos" aside={`${log.photos.length}`}>
        <PhotoGrid photos={log.photos} />
        <PhotoInput
          className="mt-2"
          size="sm"
          startIndex={log.photos.length}
          onPhotos={async (photos) => {
            await addPhotos.mutateAsync({ id: log.id, photos: photos.map((p) => ({ name: p.name, url: p.url, caption: '' })) })
            toast(`${photos.length === 1 ? 'Photo' : `${photos.length} photos`} added`)
          }}
        />
      </Section>

      <Section title="Notes">
        <Textarea
          aria-label="Notes"
          rows={3}
          placeholder="Anything else the PM should know"
          value={d.notes}
          onChange={(e) => set('notes', e.target.value)}
        />
      </Section>

      {problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-div-red/40 bg-div-red/5 p-3 text-sm">
          <div className="font-medium text-div-red">Before you sign</div>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t bg-background/95 p-3 md:static md:border-0 md:bg-transparent md:p-0">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={remove.isPending}
            onClick={async () => {
              await remove.mutateAsync(log.id)
              toast('Draft deleted')
              navigate(back)
            }}
          >
            Delete draft
          </Button>
          <Button variant="outline" className="ml-auto" disabled={update.isPending} onClick={save}>
            Save draft
          </Button>
          <Button disabled={sign.isPending} onClick={doSign}>
            Sign and submit
          </Button>
        </div>
      </div>
    </>
  )
}

function SiteLogRead({ view }: { view: SiteLogView }) {
  const { log } = view
  return (
    <>
      <Section title="Crew on site" aside={`${log.crew.length} people, ${crewHours(log)} h${log.weather ? ` · ${log.weather}` : ''}`}>
        <ul className="divide-y text-sm">
          {log.crew.map((c) => (
            <li key={c.id} className="flex justify-between gap-2 py-1.5">
              <span>
                <span className="font-medium">{c.name}</span>
                {c.company !== DIV_COMPANY && <span className="text-muted-foreground"> · {c.company}</span>}
              </span>
              <span className="tabular-nums">{c.hours} h</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Work completed">
        <ul className="space-y-2 text-sm">
          {log.work.map((w) => (
            <li key={w.id}>
              <div className="font-medium">{w.area}</div>
              <div className="text-muted-foreground">{w.description}</div>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Delays" aside={log.delays.length ? `${delayHours(log)} h lost` : 'None'}>
        {log.delays.length === 0 ? (
          <p className="text-sm text-muted-foreground">No time lost.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {log.delays.map((x) => (
              <li key={x.id}>
                <div className="font-medium">
                  {x.cause} <span className="font-normal text-muted-foreground">· {x.hoursLost} h</span>
                </div>
                <div className="text-muted-foreground">{x.description}</div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Deliveries received">
        {log.deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing delivered.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {log.deliveries.map((x) => (
              <li key={x.id}>
                <div className="font-medium">
                  {x.shipmentId ? (
                    <Link className="text-div-blue-deep hover:underline dark:text-div-blue" to={`/projects/${projectRefOf(log.projectId)}/shipping`}>
                      {x.poNumber}
                    </Link>
                  ) : (
                    x.poNumber || 'Delivery'
                  )}
                  <span className={cn('ml-2 text-xs', x.condition === 'Good' ? 'text-muted-foreground' : 'font-semibold text-div-red')}>
                    {x.condition}
                  </span>
                </div>
                <div className="text-muted-foreground">{x.description}</div>
                {x.note && <div className="text-xs text-muted-foreground">{x.note}</div>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Safety">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Toolbox talk</dt>
          <dd>{log.safety.toolboxTalk || 'None'}</dd>
          <dt className="text-muted-foreground">Incidents</dt>
          <dd className={cn(log.safety.incidents > 0 && 'font-semibold text-div-red')}>{log.safety.incidents}</dd>
          {log.safety.notes && (
            <>
              <dt className="text-muted-foreground">Notes</dt>
              <dd>{log.safety.notes}</dd>
            </>
          )}
        </dl>
      </Section>
      {log.photos.length > 0 && (
        <Section title="Photos">
          <PhotoGrid photos={log.photos} />
        </Section>
      )}
      {log.notes && (
        <Section title="Notes">
          <p className="text-sm">{log.notes}</p>
        </Section>
      )}
    </>
  )
}

function PhotoGrid({ photos }: { photos: SiteLog['photos'] }) {
  if (!photos.length) return null
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Photos">
      {photos.map((p) => (
        <li key={p.id}>
          <a href={p.url} target="_blank" rel="noreferrer">
            <img src={p.url} alt={p.caption || p.name} className="aspect-[4/3] w-full rounded-lg border object-cover" />
          </a>
          {p.caption && <div className="mt-1 text-xs text-muted-foreground">{p.caption}</div>}
        </li>
      ))}
    </ul>
  )
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-baseline justify-between gap-2">
          <CardTitle className="font-display text-sm">{title}</CardTitle>
          {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

/** Big touch targets for hours in the field: minus, the number, plus */
function Stepper({
  label,
  value,
  onChange,
  step = 0.5,
  max = 16,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  step?: number
  max?: number
}) {
  const clamp = (v: number) => Math.max(0, Math.min(max, Math.round(v / step) * step))
  return (
    <div className="flex items-center rounded-lg border">
      <button
        type="button"
        className="flex size-10 items-center justify-center text-muted-foreground"
        aria-label={`Less, ${label}`}
        onClick={() => onChange(clamp(value - step))}
      >
        <Minus className="size-4" />
      </button>
      <input
        aria-label={label}
        inputMode="decimal"
        className="h-10 w-10 bg-transparent text-center text-sm font-semibold tabular-nums outline-none"
        value={String(value)}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n)) onChange(Math.max(0, Math.min(max, n)))
        }}
      />
      <button
        type="button"
        className="flex size-10 items-center justify-center text-muted-foreground"
        aria-label={`More, ${label}`}
        onClick={() => onChange(clamp(value + step))}
      >
        <Plus className="size-4" />
      </button>
    </div>
  )
}
