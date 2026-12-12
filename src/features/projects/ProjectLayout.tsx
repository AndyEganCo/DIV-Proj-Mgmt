import { ExternalLink } from 'lucide-react'
import { NavLink, Outlet, useMatch, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { StartPunchWalkButton } from '@/features/punch/StartPunchWalkButton'
import { useProject } from './hooks'

/** Stages where crews walk the site for punch */
const PUNCH_STAGES = ['install', 'commissioning', 'closeout']

const TABS = [
  { to: '', label: 'Overview', end: true },
  { to: 'issues', label: 'Issues' },
  { to: 'punch', label: 'Punch list' },
  { to: 'drawings', label: 'Drawings' },
  { to: 'plans', label: 'Floor plans' },
  { to: 'checklists', label: 'Checklists' },
  { to: 'logs', label: 'Daily logs' },
  { to: 'meeting', label: 'Meeting' },
  { to: 'rfis', label: 'RFIs' },
  { to: 'submittals', label: 'Submittals' },
  { to: 'documents', label: 'Documents' },
  { to: 'equipment', label: 'Equipment' },
  { to: 'generate', label: 'Generate' },
  { to: 'shipping', label: 'Shipping' },
  { to: 'schedule', label: 'Schedule' },
  { to: 'change-orders', label: 'Change orders' },
  { to: 'budget', label: 'Budget' },
  { to: 'status', label: 'Status report' },
  { to: 'client', label: 'Client portal' },
  { to: 'risks', label: 'Risks' },
  { to: 'labels', label: 'QR labels' },
  { to: 'closeout', label: 'Closeout' },
  { to: 'service', label: 'Warranty and service' },
  { to: 'lessons', label: 'Lessons' },
  { to: 'team', label: 'Team and schedule' },
]

export function ProjectLayout() {
  const { projectId } = useParams()
  const { data: project, isLoading } = useProject(projectId)
  const onPunchTab = useMatch('/projects/:projectId/punch')
  if (isLoading) return <Skeleton className="h-24 rounded-3xl" />
  if (!project) return <p>Project not found.</p>
  return (
    <div>
      <div data-print="hide">
        <PageHeader
          eyebrow={`${project.number} · ${project.client.name}`}
          title={project.name}
          highlight={project.name.split(' ')[0]}
          actions={
            <>
              <Button variant="outline" asChild>
                <a href={project.sharePointUrl} target="_blank" rel="noreferrer">
                  SharePoint folder <ExternalLink />
                </a>
              </Button>
              {PUNCH_STAGES.includes(project.stage) && !onPunchTab && <StartPunchWalkButton projectId={project.id} />}
            </>
          }
        />
        <div className="mb-6 flex gap-1 overflow-x-auto border-b">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cn(
                  '-mb-px border-b-2 border-transparent px-4 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground',
                  isActive && 'border-div-blue text-foreground',
                )
              }
            >
              {t.label}
            </NavLink>
          ))}
        </div>
      </div>
      <Outlet context={{ project }} />
    </div>
  )
}
