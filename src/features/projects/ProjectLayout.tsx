import { ExternalLink } from 'lucide-react'
import { NavLink, Outlet, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useProject } from './hooks'

const TABS = [
  { to: '', label: 'Overview', end: true },
  { to: 'issues', label: 'Issues' },
  { to: 'meeting', label: 'Meeting' },
  { to: 'documents', label: 'Documents' },
  { to: 'shipping', label: 'Shipping' },
  { to: 'team', label: 'Team and schedule' },
]

export function ProjectLayout() {
  const { projectId } = useParams()
  const { data: project, isLoading } = useProject(projectId)
  if (isLoading) return <Skeleton className="h-24 rounded-3xl" />
  if (!project) return <p>Project not found.</p>
  return (
    <div>
      <div data-print="hide">
        <PageHeader
          eyebrow={`${project.code} · ${project.number} · ${project.client.name}`}
          title={project.name}
          highlight={project.name.split(' ')[0]}
          actions={
            <Button variant="outline" asChild>
              <a href={project.sharePointUrl} target="_blank" rel="noreferrer">
                SharePoint folder <ExternalLink />
              </a>
            </Button>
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
