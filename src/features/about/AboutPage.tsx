import { ArrowRight, CircleCheck, Clock, KeyRound } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { RoadmapStatus } from '@/data/api'
import { StartTourButton } from '@/features/tour/StartTourButton'
import { cn } from '@/lib/utils'
import { useDemoStory, useRoadmap } from './hooks'

const STATUS: Record<RoadmapStatus, { label: string; className: string; icon: typeof CircleCheck }> = {
  live: { label: 'Live in demo', className: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri', icon: CircleCheck },
  it: { label: 'Needs IT approval', className: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange', icon: KeyRound },
  planned: { label: 'Later', className: 'bg-muted text-muted-foreground', icon: Clock },
}

function StatusPill({ status }: { status: RoadmapStatus }) {
  const s = STATUS[status]
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', s.className)}>
      <s.icon className="size-3" />
      {s.label}
    </span>
  )
}

function DemoStoryCard() {
  const { data: story } = useDemoStory()
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">What to show on Grace Fellowship</CardTitle>
        <p className="text-sm text-muted-foreground">Three real problems in the demo data. Each one is a click away.</p>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-3">
        {!story && [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        {story?.map((b) => (
          <Link
            key={b.key}
            to={b.to}
            className="group flex flex-col gap-1 rounded-2xl border p-4 transition hover:border-div-blue hover:bg-div-blue/5"
          >
            <div className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', b.active ? 'bg-div-red' : 'bg-div-capri')} aria-hidden />
              <span className="font-semibold">{b.title}</span>
            </div>
            <p className="flex-1 text-sm text-muted-foreground">{b.detail}</p>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-div-blue-deep dark:text-div-blue">
              Open <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  )
}

export function AboutPage() {
  const { data } = useRoadmap()

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <PageHeader
        eyebrow="Roadmap"
        title="From issue tracker to full lifecycle"
        highlight="full lifecycle"
        description="One place to run a Diversified project, built in five phases. Each phase starts once the one before it is in use."
        actions={<StartTourButton />}
      />

      {data && (
        <div className="grid grid-cols-3 gap-3">
          {(
            [
              ['live', data.summary.live, 'live in this demo'],
              ['it', data.summary.it, 'wait on IT approval'],
              ['planned', data.summary.planned, 'in later phases'],
            ] as const
          ).map(([key, n, label]) => (
            <Card key={key} className="gap-1 rounded-2xl px-4 py-4 sm:px-6">
              <div className="font-display text-2xl font-bold text-div-navy md:text-3xl dark:text-white">{n}</div>
              <div className="text-xs text-muted-foreground sm:text-sm">{label}</div>
            </Card>
          ))}
        </div>
      )}

      <DemoStoryCard />

      <section aria-label="Phases" className="grid gap-4 lg:grid-cols-2">
        {!data && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56 rounded-3xl" />)}
        {data?.phases.map((p) => (
          <Card key={p.number} className="rounded-3xl">
            <CardHeader>
              <div className="flex items-center gap-3">
                <span className="font-display flex size-8 shrink-0 items-center justify-center rounded-md bg-div-navy text-sm font-bold text-white dark:bg-div-blue/15 dark:text-div-blue">
                  {p.number}
                </span>
                <div className="min-w-0">
                  <CardTitle className="font-display text-lg">Phase {p.number}. {p.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">{p.summary}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {p.items.map((item) => (
                  <li key={item.label} className="flex items-start justify-between gap-3 py-2 text-sm">
                    {item.to ? (
                      <Link to={item.to} className="text-div-blue-deep hover:underline dark:text-div-blue">
                        {item.label}
                      </Link>
                    ) : (
                      <span>{item.label}</span>
                    )}
                    <StatusPill status={item.status} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </section>

      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="font-display">What switches on with IT approval</CardTitle>
          <p className="text-sm text-muted-foreground">
            Every connection below is built against a stand in today. The screens stay the same when the real one is turned on.
          </p>
        </CardHeader>
        <CardContent>
          <dl className="divide-y sm:hidden">
            {data?.integrations.map((i) => (
              <div key={i.name} className="py-3 text-sm">
                <dt className="font-semibold">{i.name}</dt>
                <dd className="mt-1 text-muted-foreground">Today: {i.today}</dd>
                <dd className="mt-0.5">With approval: {i.withApproval}</dd>
              </div>
            ))}
          </dl>
          <Table className="max-sm:hidden">
            <TableHeader>
              <TableRow>
                <TableHead>Connection</TableHead>
                <TableHead>In this demo</TableHead>
                <TableHead>With IT approval</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.integrations.map((i) => (
                <TableRow key={i.name}>
                  <TableCell className="font-medium">{i.name}</TableCell>
                  <TableCell className="whitespace-normal text-muted-foreground">{i.today}</TableCell>
                  <TableCell className="whitespace-normal">{i.withApproval}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
