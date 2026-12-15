import { PageSuspense } from '@/components/PageOutline'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { featureOn } from '@/app/features'
import { cn } from '@/lib/utils'
import { StartPunchWalkButton } from '@/features/punch/StartPunchWalkButton'
import { useMyProjectFocus, useProject } from './hooks'
import { activeTabFor, splitProjectTabs } from './tabs'
import { projectRef } from '@/lib/projectRef'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

/** Stages where crews walk the site for punch */
const PUNCH_STAGES = ['install', 'commissioning', 'closeout']


export function ProjectLayout() {
  const projectId = useProjectId()
  const { data: project, isLoading } = useProject(projectId)
  // Header buttons live on the overview only, so each tab keeps one main action of its own.
  const onOverview = useMatch('/projects/:projectId')
  const { pathname } = useLocation()
  const { data: focus = 'general' } = useMyProjectFocus(projectId)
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
            onOverview ? (
              <>
                {project.sharePointUrl && featureOn('documents') && (
                  <Button variant="outline" asChild>
                    <a href={project.sharePointUrl} target="_blank" rel="noreferrer">
                      SharePoint folder <ExternalLink />
                    </a>
                  </Button>
                )}
                {featureOn('punch') && PUNCH_STAGES.includes(project.stage) && <StartPunchWalkButton projectId={project.id} />}
              </>
            ) : undefined
          }
        />
        <ProjectTabs focus={focus} active={activeTabFor(pathname, projectRef(project))} />
      </div>
      <PageSuspense><Outlet context={{ project }} /></PageSuspense>
    </div>
  )
}

const tabClass = '-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground'

function ProjectTabs({ focus, active }: { focus: Parameters<typeof splitProjectTabs>[0]; active: string | null }) {
  const { primary, more } = splitProjectTabs(focus, active)
  const strip = useRef<HTMLDivElement>(null)
  // On a phone the strip scrolls sideways: keep the open tab in view.
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-current="page"]')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <nav aria-label="Project sections" className="mb-6 flex items-end gap-1 border-b">
      <div ref={strip} className="flex min-w-0 flex-1 gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
        {primary.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cn(tabClass, isActive && 'border-div-blue text-foreground')}>
            {t.label}
          </NavLink>
        ))}
      </div>
      {more.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(tabClass, 'inline-flex shrink-0 items-center gap-1')}>
            More <ChevronDown className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[60vh] w-52 overflow-y-auto">
            {more.map((t) => (
              <DropdownMenuItem key={t.to} asChild>
                <Link to={t.to}>{t.label}</Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  )
}
