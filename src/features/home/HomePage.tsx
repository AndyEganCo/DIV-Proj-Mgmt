import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { PastDueBadge, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { getCurrentUser, issueNumber, listIssues, listProjects } from '@/data/api'
import { daysPast } from '@/lib/dates'
import { TodayLogsCard } from '@/features/site-logs/TodayLogsCard'

export function HomePage() {
  const me = getCurrentUser()!
  const { data: issues = [] } = useQuery({ queryKey: ['issues', { assigneeId: me.id, open: true }], queryFn: () => listIssues({ assigneeId: me.id, open: true }) })
  const { data: projects = [] } = useQuery({ queryKey: ['projects', { mine: true }], queryFn: () => listProjects({ mine: true }) })
  const code = (pid: string) => projects.find((p) => p.id === pid)?.code ?? ''
  const pastDue = issues.filter((i) => i.dueDate && daysPast(i.dueDate) > 0).length

  return (
    <div className="space-y-6">
      <PageHeader title="My work" eyebrow={me.name} description={`${issues.length} open items assigned to you, ${pastDue} past due.`} />
      <TodayLogsCard />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="font-display">My open issues</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {issues.length === 0 && <p className="text-sm text-muted-foreground">Nothing assigned to you. Nice.</p>}
            {issues.slice(0, 12).map((i) => (
              <Link
                key={i.id}
                to={`/projects/${i.projectId}/issues/${i.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 hover:bg-muted/50"
              >
                <span className="font-mono text-xs text-muted-foreground sm:w-28">
                  {code(i.projectId)} {issueNumber(i.seq)}
                </span>
                <span className="min-w-0 basis-full truncate text-sm font-medium sm:flex-1 sm:basis-auto">{i.title}</span>
                {i.dueDate && <PastDueBadge days={daysPast(i.dueDate)} />}
                <PriorityBadge priority={i.priority} />
                <StatusBadge status={i.status} />
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-display">My projects</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {projects.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-muted">
                <span className="size-3 rounded-full" style={{ backgroundColor: p.color }} />
                <span className="flex-1 text-sm font-medium">{p.name}</span>
                <span className="text-xs text-muted-foreground">{p.openIssues} open</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
