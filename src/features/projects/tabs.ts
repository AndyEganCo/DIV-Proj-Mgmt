import { featureOn, type FeatureKey } from '@/app/features'
import type { ProjectFocus } from '@/data/api'

export interface ProjectTab {
  to: string
  /** The tab shows when this feature, or any of these features, is on */
  feature: FeatureKey | FeatureKey[]
  label: string
  end?: boolean
}

/** Every project tab, in the order they appear under More. Routes are stable: notifications link to them. */
export const PROJECT_TABS: ProjectTab[] = [
  { to: '', feature: ['projects', 'projectList'], label: 'Overview', end: true },
  { to: 'issues', feature: 'issues', label: 'Issues' },
  { to: 'punch', feature: 'punch', label: 'Punch list' },
  { to: 'checklists', feature: 'checklists', label: 'Checklists' },
  { to: 'logs', feature: 'siteLogs', label: 'Daily logs' },
  { to: 'schedule', feature: 'projectSchedule', label: 'Schedule' },
  { to: 'drawings', feature: 'drawings', label: 'Drawings' },
  { to: 'plans', feature: 'plans', label: 'Floor plans' },
  { to: 'meeting', feature: 'meeting', label: 'Meeting' },
  { to: 'rfis', feature: 'rfis', label: 'RFIs' },
  { to: 'submittals', feature: 'submittals', label: 'Submittals' },
  { to: 'documents', feature: 'documents', label: 'Documents' },
  { to: 'generate', feature: 'generate', label: 'Generate' },
  { to: 'equipment', feature: 'equipment', label: 'Equipment' },
  { to: 'purchase-orders', feature: 'purchaseOrders', label: 'Purchase orders' },
  { to: 'shipping', feature: ['shipping', 'purchaseOrders'], label: 'Shipping' },
  { to: 'change-orders', feature: 'changeOrders', label: 'Change orders' },
  { to: 'budget', feature: 'budget', label: 'Budget' },
  { to: 'status', feature: 'statusReports', label: 'Status report' },
  { to: 'risks', feature: 'risks', label: 'Risks' },
  { to: 'client', feature: ['portal', 'outsidePortal'], label: 'Client portal' },
  { to: 'labels', feature: 'labels', label: 'QR labels' },
  { to: 'closeout', feature: 'closeout', label: 'Closeout' },
  { to: 'service', feature: 'service', label: 'Warranty and service' },
  { to: 'lessons', feature: 'lessons', label: 'Lessons' },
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
export function splitProjectTabs(
  focus: ProjectFocus,
  activeTo: string | null,
  on: (key: FeatureKey) => boolean = featureOn,
): { primary: ProjectTab[]; more: ProjectTab[] } {
  // Switched off features have no tab at all
  const tabs = PROJECT_TABS.filter((t) => (Array.isArray(t.feature) ? t.feature.some(on) : on(t.feature)))
  const keys = PRIMARY[focus].filter((k) => tabs.some((t) => t.to === k))
  const pick = (ks: string[]) => ks.map((k) => tabs.find((t) => t.to === k)!).filter(Boolean)
  // A More menu holding up to four tabs only hides them (the beta, with few tabs on): show them
  // inline, in a fixed order so tabs do not move as people switch between them
  const rest = tabs.filter((t) => !keys.includes(t.to))
  if (rest.length <= 4) return { primary: [...pick(keys), ...rest], more: [] }
  if (activeTo !== null && !keys.includes(activeTo) && tabs.some((t) => t.to === activeTo)) keys.push(activeTo)
  return { primary: pick(keys), more: tabs.filter((t) => !keys.includes(t.to)) }
}

/** The tab a project path belongs to, for example /projects/p-1/rfis/r-2 gives 'rfis'. */
export function activeTabFor(pathname: string, projectId: string): string | null {
  const prefix = `/projects/${projectId}`
  if (!pathname.startsWith(prefix)) return null
  const first = pathname.slice(prefix.length).split('/').filter(Boolean)[0] ?? ''
  return first
}
