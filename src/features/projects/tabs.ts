import type { ProjectFocus } from '@/data/api'

export interface ProjectTab {
  to: string
  label: string
  end?: boolean
}

/** Every project tab, in the order they appear under More. Routes are stable: notifications link to them. */
export const PROJECT_TABS: ProjectTab[] = [
  { to: '', label: 'Overview', end: true },
  { to: 'issues', label: 'Issues' },
  { to: 'punch', label: 'Punch list' },
  { to: 'checklists', label: 'Checklists' },
  { to: 'logs', label: 'Daily logs' },
  { to: 'schedule', label: 'Schedule' },
  { to: 'drawings', label: 'Drawings' },
  { to: 'plans', label: 'Floor plans' },
  { to: 'meeting', label: 'Meeting' },
  { to: 'rfis', label: 'RFIs' },
  { to: 'submittals', label: 'Submittals' },
  { to: 'documents', label: 'Documents' },
  { to: 'generate', label: 'Generate' },
  { to: 'equipment', label: 'Equipment' },
  { to: 'shipping', label: 'Shipping' },
  { to: 'change-orders', label: 'Change orders' },
  { to: 'budget', label: 'Budget' },
  { to: 'status', label: 'Status report' },
  { to: 'risks', label: 'Risks' },
  { to: 'client', label: 'Client portal' },
  { to: 'labels', label: 'QR labels' },
  { to: 'closeout', label: 'Closeout' },
  { to: 'service', label: 'Warranty and service' },
  { to: 'lessons', label: 'Lessons' },
]

/** The tabs each kind of person reaches for most. Everything else stays one tap away under More. */
const PRIMARY: Record<ProjectFocus, string[]> = {
  pm: ['', 'issues', 'schedule', 'meeting', 'rfis', 'change-orders', 'budget', 'status', 'closeout'],
  engineering: ['', 'issues', 'drawings', 'rfis', 'submittals', 'equipment', 'documents', 'checklists'],
  field: ['', 'issues', 'punch', 'checklists', 'logs', 'plans', 'drawings', 'shipping'],
  leadership: ['', 'issues', 'schedule', 'budget', 'status', 'risks', 'change-orders'],
  general: ['', 'issues', 'schedule', 'documents', 'drawings', 'checklists'],
}

/**
 * Split the tabs for one person: the main strip in their order, the rest for the More menu.
 * The tab that is open always shows in the strip, so people can see where they are.
 */
export function splitProjectTabs(focus: ProjectFocus, activeTo: string | null): { primary: ProjectTab[]; more: ProjectTab[] } {
  const keys = [...PRIMARY[focus]]
  if (activeTo !== null && !keys.includes(activeTo) && PROJECT_TABS.some((t) => t.to === activeTo)) keys.push(activeTo)
  const primary = keys.map((k) => PROJECT_TABS.find((t) => t.to === k)!).filter(Boolean)
  const more = PROJECT_TABS.filter((t) => !keys.includes(t.to))
  return { primary, more }
}

/** The tab a project path belongs to, for example /projects/p-1/rfis/r-2 gives 'rfis'. */
export function activeTabFor(pathname: string, projectId: string): string | null {
  const prefix = `/projects/${projectId}`
  if (!pathname.startsWith(prefix)) return null
  const first = pathname.slice(prefix.length).split('/').filter(Boolean)[0] ?? ''
  return first
}
