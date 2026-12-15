import { Printer, QrCode as QrIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import type { LabelTarget } from '@/data/api'
import { cn } from '@/lib/utils'
import { useProject } from '@/features/projects/hooks'
import { useLabelTargets } from './hooks'
import { QrCode } from './QrCode'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

type Show = 'all' | 'room' | 'rack'

function Label({ t, code, origin }: { t: LabelTarget; code: string; origin: string }) {
  return (
    <div className="flex break-inside-avoid items-center gap-3 rounded-lg border border-black/20 bg-white p-3 text-black print:rounded-none">
      <QrCode value={`${origin}${t.path}`} className="size-24 shrink-0" />
      <div className="min-w-0">
        <div className="text-[10px] font-semibold tracking-wide text-black/60 uppercase">
          {code} · {t.kind === 'rack' ? 'Rack' : 'Room'}
        </div>
        <div className="font-display text-base leading-tight font-bold">{t.name}</div>
        <div className="text-xs text-black/70">{t.detail}</div>
        <div className="mt-1 text-[10px] text-black/60">Scan for issues, checklists and gear</div>
      </div>
    </div>
  )
}

/** /projects/:projectId/labels: pick rooms and racks and print a sheet of QR labels */
export function LabelsTab() {
  const projectId = useProjectId() ?? ''
  const { data: project } = useProject(projectId)
  const { data: targets, isLoading } = useLabelTargets(projectId)
  const [show, setShow] = useState<Show>('all')
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  if (isLoading || !targets || !project) return <Skeleton className="h-80 rounded-xl" />
  const visible = targets.filter((t) => show === 'all' || t.kind === show)
  const chosen = visible.filter((t) => !skip.has(t.id))
  const toggle = (id: string) =>
    setSkip((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="max-w-xl text-sm text-muted-foreground">
          Stick a label on each rack and room door. Anyone on site scans it with a phone camera to see open issues, checklists and gear for that spot,
          or log a new issue there.
        </p>
        <Button onClick={() => window.print()} disabled={!chosen.length}>
          <Printer /> Print {chosen.length} labels
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[300px_1fr]">
        <Card className="gap-3 p-4 print:hidden">
          <div className="flex rounded-lg border p-0.5 text-xs" role="group" aria-label="Label type">
            {(['all', 'room', 'rack'] as Show[]).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={show === s}
                onClick={() => setShow(s)}
                className={cn('flex-1 rounded-md px-2 py-1 font-medium text-muted-foreground', show === s && 'bg-secondary text-foreground')}
              >
                {s === 'all' ? 'All' : s === 'room' ? 'Rooms' : 'Racks'}
              </button>
            ))}
          </div>
          <ul className="grid gap-1">
            {visible.map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-sm">
                <Checkbox id={`lbl-${t.id}`} checked={!skip.has(t.id)} onCheckedChange={() => toggle(t.id)} />
                <label htmlFor={`lbl-${t.id}`} className={cn('flex-1 truncate', t.kind === 'rack' && 'pl-3')}>
                  {t.name} <span className="text-xs text-muted-foreground">{t.kind === 'rack' ? 'rack' : ''}</span>
                </label>
                <Link
                  to={t.path}
                  className="text-xs font-medium text-div-blue-deep hover:underline dark:text-div-blue"
                  aria-label={`Open the scan page for ${t.name}`}
                >
                  <QrIcon className="size-4" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-2 print:gap-2" data-testid="label-sheet">
          {chosen.map((t) => (
            <Label key={t.id} t={t} code={project.code} origin={origin} />
          ))}
        </div>
      </div>
    </div>
  )
}
