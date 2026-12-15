import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { UserAvatar } from '@/components/UserAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { canManageTeam, isAdmin, PROJECT_ROLES, type ProjectOverview } from '@/data/api'
import { featureOn } from '@/app/features'
import { formatDate } from '@/lib/dates'
import { ChecklistProgressCard } from '../checklists/ChecklistProgressCard'
import { LatestReportCard } from '@/features/status-report/LatestReportCard'
import { useProjectOverview } from './hooks'
import { TeamEditor } from './TeamEditor'
import { IssuesByStatus, OverviewSkeleton, PastDueList, RecentActivity, SectionCard, Stats } from './ProjectOverviewPage'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const roleLabel = (role: string) => PROJECT_ROLES.find((r) => r.role === role)?.label ?? role

/**
 * The beta's project page: issue health, the D365 header fields from the last export,
 * the team and recent activity. Only real data, nothing mocked.
 */
export function ProjectInfoPage() {
  const projectId = useProjectId()
  const { data, isLoading } = useProjectOverview(projectId)
  if (isLoading) return <OverviewSkeleton />
  if (!data) return <p className="text-sm text-muted-foreground">Project not found.</p>
  const base = `/projects/${projectRefOf(data.project.id)}`
  return (
    <div className="space-y-6">
      <Stats data={data} base={base} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <IssuesByStatus data={data} base={base} />
          <PastDueList data={data} base={base} />
          <RecentActivity items={data.recentActivity} base={base} />
        </div>
        <div className="space-y-6">
          {featureOn('checklists') && <ChecklistProgressCard projectId={data.project.id} />}
          {featureOn('statusReports') && <LatestReportCard projectId={data.project.id} />}
          <D365Details data={data} />
          <Team data={data} />
        </div>
      </div>
    </div>
  )
}

function D365Details({ data }: { data: ProjectOverview }) {
  const d = data.project.d365
  const rows: [string, string | null | undefined][] = [
    ['Project ID', data.project.number],
    ['Client', data.client.name],
    ['Status', d?.status],
    ['Stage', d?.stage],
    ['Project type', d?.projectType],
    ['Contract ID', d?.contractId],
    ['Legal entity', d?.legalEntity],
    ['Project manager', d?.projectManager],
    ['Program manager', d?.programManager],
    ['Design engineer', d?.designEngineer],
    ['Coordinator', d?.coordinator],
    ['Sales engineer', d?.salesEngineer],
    ['Actual start', d?.actualStart ? formatDate(d.actualStart) : null],
    ['Actual end', d?.actualEnd ? formatDate(d.actualEnd) : null],
  ]
  return (
    <SectionCard title="Project details">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-4 text-xs text-muted-foreground">
        {d ? `From the D365 export imported ${formatDate(d.importedAt.slice(0, 10))}.` : 'Not imported from D365 yet.'}
        {isAdmin() && (
          <>
            {' '}
            <Link to="/projects" className="text-link hover:underline">
              Import a newer export
            </Link>
          </>
        )}
      </p>
    </SectionCard>
  )
}

function Team({ data }: { data: ProjectOverview }) {
  const [open, setOpen] = useState(false)
  // The team, admins and leads manage the team here (Andy, Dec 15). The database checks it too.
  const { data: canManage = false } = useQuery({ queryKey: ['can-manage-team', data.project.id], queryFn: () => canManageTeam(data.project.id) })
  return (
    <SectionCard
      title="Team"
      action={
        canManage ? (
          <Button variant="link" size="sm" className="h-auto p-0 text-xs font-semibold" onClick={() => setOpen(true)}>
            Manage team
          </Button>
        ) : undefined
      }
    >
      {data.team.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one is on this team yet.</p>
      ) : (
        <ul className="space-y-3">
          {data.team.map((m) => (
            <li key={m.user.id} className="flex items-center gap-3">
              <UserAvatar user={m.user} className="size-8" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{m.user.name}</div>
                {m.user.title && <div className="truncate text-xs text-muted-foreground">{m.user.title}</div>}
              </div>
              <div className="flex shrink-0 gap-1">
                {m.eor && <Badge variant="secondary" title="Engineer of record">EOR</Badge>}
                <Badge variant="secondary">{roleLabel(m.role)}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
            <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
              <DialogTitle className="font-display text-lg">Manage team</DialogTitle>
              <DialogDescription>
                {data.project.number} {data.project.name}. Add people, set their role and mark one DE as the engineer of record (EOR).
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <TeamEditor project={data.project} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </SectionCard>
  )
}
