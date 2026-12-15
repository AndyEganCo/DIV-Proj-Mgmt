import { ArrowLeft, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DivMark } from '@/components/DivMark'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import type { PunchItem, PunchReport } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { usePunchReport, usePunchTeam } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/**
 * /projects/:projectId/punch/report: the punch list as a document, grouped by
 * room. The browser's print dialog saves it as a PDF; the print stylesheet
 * drops the toolbar and keeps each room's header with its first rows.
 * Paper stays white in dark mode because it is a document.
 */
export function PunchReportPage() {
  const projectId = useProjectId() ?? ''
  const [clientCopy, setClientCopy] = useState(false)
  const [includeClosed, setIncludeClosed] = useState(false)
  const { data: report, isLoading } = usePunchReport(projectId, { clientCopy, includeClosed })
  const { data: team = [] } = usePunchTeam(projectId)
  const nameOf = (id: string | null) => team.find((m) => m.userId === id)?.user.name ?? ''

  return (
    <div className="min-h-dvh bg-muted/50 print:bg-white">
      <div className="sticky top-0 z-10 border-b bg-background print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/projects/${projectRefOf(projectId)}/punch`}>
              <ArrowLeft /> Punch list
            </Link>
          </Button>
          <div className="flex flex-1 flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch id="pr-client" checked={clientCopy} onCheckedChange={setClientCopy} />
              <Label htmlFor="pr-client" className="text-sm">
                Client copy
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="pr-closed" checked={includeClosed} onCheckedChange={setIncludeClosed} />
              <Label htmlFor="pr-closed" className="text-sm">
                Include closed
              </Label>
            </div>
          </div>
          <Button onClick={() => window.print()}>
            <Printer /> Print or save PDF
          </Button>
        </div>
      </div>

      {isLoading || !report ? (
        <div className="mx-auto max-w-4xl p-4">
          {isLoading ? <Skeleton className="h-[60vh] rounded-3xl" /> : <p className="text-sm">Project not found.</p>}
        </div>
      ) : (
        <ReportDocument report={report} clientCopy={clientCopy} includeClosed={includeClosed} nameOf={nameOf} />
      )}
    </div>
  )
}

function ReportDocument({
  report,
  clientCopy,
  includeClosed,
  nameOf,
}: {
  report: PunchReport
  clientCopy: boolean
  includeClosed: boolean
  nameOf: (id: string | null) => string
}) {
  const { project, groups } = report
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  const scope = [clientCopy ? 'Client visible items' : 'All items', includeClosed ? 'open and closed' : 'open only'].join(', ')

  return (
    <article
      className={cn(
        'punch-report mx-auto my-6 max-w-4xl rounded-3xl bg-white p-6 text-neutral-900 shadow-sm ring-1 ring-black/5 sm:p-10',
        'print:my-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-div-navy pb-5">
        <div className="flex items-center gap-3 text-div-navy">
          <DivMark className="size-10" />
          <div className="leading-tight">
            <div className="font-display text-xs font-bold tracking-widest uppercase">Diversified</div>
            <h1 className="font-display text-2xl font-bold">
              Punch <span className="text-div-blue-deep">list</span>
            </h1>
          </div>
        </div>
        <div className="text-right text-xs text-neutral-600">
          <div>Generated {formatDate(report.generatedAt.slice(0, 10))}</div>
          <div>by {report.generatedBy}</div>
        </div>
      </header>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <Meta label="Project" value={project.name} />
        <Meta label="Number" value={project.number} />
        <Meta label="Client" value={project.client} />
        <Meta label="Site" value={project.siteAddress} className="col-span-2" />
        <Meta label="Project manager" value={project.pm} />
      </dl>

      <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-neutral-100 px-3 py-1 font-semibold">{count} listed</span>
        <span className="rounded-full bg-neutral-100 px-3 py-1">{report.totals.open} open</span>
        <span className="rounded-full bg-neutral-100 px-3 py-1">{report.totals.closed} closed</span>
        <span className="rounded-full bg-neutral-100 px-3 py-1">{groups.length} {groups.length === 1 ? 'room' : 'rooms'}</span>
        <span className="text-neutral-500">{scope}</span>
      </div>

      {groups.length === 0 ? (
        <p className="mt-10 rounded-2xl border border-dashed border-neutral-300 py-10 text-center text-sm text-neutral-500">No punch items match this report.</p>
      ) : (
        groups.map((g) => (
          <section key={g.locationId ?? 'none'} className="mt-7 break-inside-auto" aria-label={g.label}>
            <h2 className="flex items-baseline justify-between border-b border-neutral-300 pb-1.5 font-display text-base font-bold text-div-navy break-after-avoid">
              {g.label}
              <span className="text-xs font-medium text-neutral-500">
                {g.items.length} {g.items.length === 1 ? 'item' : 'items'}
              </span>
            </h2>
            <table className="mt-1 w-full table-fixed border-collapse text-left text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="w-16 py-1.5 pr-2 font-semibold">No.</th>
                  <th className="py-1.5 pr-2 font-semibold">Item</th>
                  <th className="hidden w-32 py-1.5 pr-2 font-semibold sm:table-cell print:table-cell">Assigned to</th>
                  <th className="w-16 py-1.5 pr-2 font-semibold">Priority</th>
                  <th className="hidden w-16 py-1.5 pr-2 font-semibold sm:table-cell print:table-cell">Due</th>
                  <th className="w-28 py-1.5 pr-2 font-semibold">Status</th>
                  <th className="w-6 py-1.5 font-semibold" aria-label="Done">
                    <span className="sr-only">Signed off</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((item) => (
                  <ReportRow key={item.id} item={item} assignee={nameOf(item.assigneeId)} />
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}

      <footer className="mt-12 grid gap-8 text-xs text-neutral-600 sm:grid-cols-2 print:grid-cols-2 break-inside-avoid">
        <Signature label="Walked by, Diversified" />
        <Signature label={`Accepted by, ${project.client}`} />
      </footer>
    </article>
  )
}

function ReportRow({ item, assignee }: { item: PunchItem; assignee: string }) {
  return (
    <tr className="break-inside-avoid border-b border-neutral-200 align-top last:border-0">
      <td className="py-2 pr-2 font-mono text-neutral-600">{item.number}</td>
      <td className="py-2 pr-2">
        <div className="flex gap-2">
          {item.photoUrl && <img src={item.photoUrl} alt="" className="size-12 shrink-0 rounded-md object-cover" />}
          <div>
            <div className="font-medium text-neutral-900">{item.title}</div>
            {item.system && <div className="text-neutral-500">{item.system}</div>}
          </div>
        </div>
      </td>
      <td className="hidden py-2 pr-2 sm:table-cell print:table-cell">{assignee || <span className="text-neutral-400">Unassigned</span>}</td>
      <td className="py-2 pr-2">{item.priority}</td>
      <td className="hidden py-2 pr-2 sm:table-cell print:table-cell">{formatDate(item.dueDate, 'MMM d')}</td>
      <td className="py-2 pr-2">{item.status}</td>
      <td className="py-2">
        <span className="block size-4 rounded border border-neutral-400" aria-hidden />
      </td>
    </tr>
  )
}

function Meta({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}

function Signature({ label }: { label: string }) {
  return (
    <div>
      <div className="h-10 border-b border-neutral-400" />
      <div className="mt-1.5 flex justify-between">
        <span>{label}</span>
        <span>Date</span>
      </div>
    </div>
  )
}
