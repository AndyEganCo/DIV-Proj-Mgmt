import { CalendarRange, Upload } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useDepartments, useDivisions, useUsers } from '@/features/admin/hooks'
import { DivisionsCard } from './divisions'
import { ProjectsTab } from '@/features/admin/ProjectsTab'
import { ViewsTab } from '@/features/admin/ViewsTab'
import { ImportPeopleDialog } from '@/features/schedule/setup/ImportPeopleDialog'
import { ImportScheduleDialog } from '@/features/schedule/setup/ImportScheduleDialog'
import { useScheduleSetup } from '@/features/schedule/setup/hooks'
import type { Team, User } from '@/data/types'
import { cn } from '@/lib/utils'
import { AuditTab } from './AuditTab'
import { DeletedIssuesTab } from './DeletedIssuesTab'
import { EmailInboxTab } from './EmailInboxTab'
import { HolidaysTab } from './HolidaysTab'
import { DepartmentsCard, PeopleCard, PersonDialog, TeamDialog, TeamsCard } from './peopleAndTeams'
import { ProjectsImportTab } from './ProjectsImportTab'
import { SettingsTab } from './SettingsTab'

export const ADMIN_TABS = [
  { key: 'users', label: 'Users' },
  { key: 'divisions', label: 'Divisions' },
  { key: 'departments', label: 'Departments' },
  { key: 'teams', label: 'Schedule teams' },
  { key: 'project-teams', label: 'Project teams' },
  { key: 'projects', label: 'Projects' },
  { key: 'holidays', label: 'Holidays' },
  { key: 'views', label: 'Schedule views' },
  { key: 'settings', label: 'Settings' },
  { key: 'email-inbox', label: 'Email inbox' },
  { key: 'deleted-issues', label: 'Deleted tasks' },
  { key: 'audit', label: 'Audit log' },
] as const
export type AdminTab = (typeof ADMIN_TABS)[number]['key']

/** Which tab to open: ?tab=, or project teams when a project page sent you here with ?project= */
export function adminTabFrom(params: URLSearchParams): AdminTab {
  const asked = ADMIN_TABS.find((t) => t.key === params.get('tab'))?.key
  return asked ?? (params.get('project') ? 'project-teams' : 'users')
}

/**
 * The beta's admin area, one place for everything an admin runs: people and their access,
 * teams, project teams, projects from D365, holidays, schedule views, settings and the audit
 * log. The route is admin only (RequireAdmin), and every change is checked again by the
 * database (RLS, the role guard and the schedule-people function).
 */
export function BetaAdminPage() {
  const [params, setParams] = useSearchParams()
  const tab = adminTabFrom(params)
  const pick = (key: AdminTab) => {
    const next = new URLSearchParams({ tab: key })
    // Keep the project a Manage team link picked
    if (key === 'project-teams' && params.get('project')) next.set('project', params.get('project')!)
    setParams(next, { replace: true })
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Admin" description="People and access, teams, projects, holidays and settings." className="pb-0" />
      <nav aria-label="Admin sections" className="flex w-fit max-w-full overflow-x-auto rounded-lg border bg-card p-0.5">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() => pick(t.key)}
            className={cn(
              'rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground',
              tab === t.key && 'bg-div-navy text-white hover:text-white dark:bg-accent',
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === 'users' && <UsersTab />}
      {tab === 'divisions' && <DivisionsTab />}
      {tab === 'departments' && <DepartmentsTab />}
      {tab === 'teams' && <TeamsTab />}
      {tab === 'project-teams' && <ProjectsTab />}
      {tab === 'projects' && <ProjectsImportTab />}
      {tab === 'holidays' && <HolidaysTab />}
      {tab === 'views' && <ViewsTab />}
      {tab === 'settings' && <SettingsTab />}
      {tab === 'email-inbox' && <EmailInboxTab />}
      {tab === 'deleted-issues' && <DeletedIssuesTab />}
      {tab === 'audit' && <AuditTab />}
    </div>
  )
}

function UsersTab() {
  const { data: setup } = useScheduleSetup()
  const { data: users } = useUsers()
  const { data: departments } = useDepartments()
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [importingSchedule, setImportingSchedule] = useState(false)
  if (!setup || !users || !departments) return <Skeleton className="h-64 rounded-xl" />
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => setImportingSchedule(true)}>
          <CalendarRange />
          Import schedule
        </Button>
        <Button variant="outline" onClick={() => setImporting(true)}>
          <Upload />
          Add from Excel
        </Button>
        <Button onClick={() => setEditing('new')}>Add person</Button>
      </div>
      <PeopleCard teams={setup.teams} departments={departments} people={users} onEdit={setEditing} />
      <ImportPeopleDialog open={importing} onOpenChange={setImporting} />
      <ImportScheduleDialog open={importingSchedule} onOpenChange={setImportingSchedule} />
      {editing && <PersonDialog person={editing === 'new' ? null : editing} teams={setup.teams} departments={departments} onClose={() => setEditing(null)} />}
    </div>
  )
}

function TeamsTab() {
  const { data: setup } = useScheduleSetup()
  const [editing, setEditing] = useState<Team | 'new' | null>(null)
  if (!setup) return <Skeleton className="h-64 rounded-xl" />
  return (
    <>
      <TeamsCard teams={setup.teams} people={setup.people} onEdit={setEditing} />
      {editing && <TeamDialog team={editing === 'new' ? null : editing} people={setup.people} onClose={() => setEditing(null)} />}
    </>
  )
}

function DivisionsTab() {
  const { data: divisions } = useDivisions()
  if (!divisions) return <Skeleton className="h-64 rounded-xl" />
  return <DivisionsCard divisions={divisions} />
}

function DepartmentsTab() {
  const { data: departments } = useDepartments()
  if (!departments) return <Skeleton className="h-64 rounded-xl" />
  return <DepartmentsCard departments={departments} />
}
