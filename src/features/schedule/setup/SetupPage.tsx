import { CalendarRange, Upload } from 'lucide-react'
import { useState } from 'react'
import { Navigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { isAdmin } from '@/data/api'
import type { Team, User } from '@/data/types'
import { useDepartments } from '@/features/admin/hooks'
import { PeopleCard, PersonDialog, TeamDialog, TeamsCard } from '@/features/admin/beta/peopleAndTeams'
import { ScheduleTabs } from '../ScheduleTabs'
import { useScheduleSetup } from './hooks'
import { ImportPeopleDialog } from './ImportPeopleDialog'
import { ImportScheduleDialog } from './ImportScheduleDialog'

/** Admins set up the team schedule: teams and leads, and who is on the schedule. */
export function SetupPage() {
  const { data, isLoading } = useScheduleSetup()
  const departments = useDepartments().data ?? []
  const [teamDialog, setTeamDialog] = useState<Team | 'new' | null>(null)
  const [personDialog, setPersonDialog] = useState<User | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [importingSchedule, setImportingSchedule] = useState(false)
  if (!isAdmin()) return <Navigate to="/schedule" replace />
  return (
    <div className="space-y-4">
      <PageHeader
        title="Team schedule setup"
        description="Teams, leads and the people on the schedule."
        actions={
          <>
            <Button variant="outline" onClick={() => setImportingSchedule(true)}>
              <CalendarRange />
              <span className="max-sm:sr-only">Import schedule</span>
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <Upload />
              <span className="max-sm:sr-only">Add from Excel</span>
            </Button>
            <Button onClick={() => setPersonDialog('new')}>Add person</Button>
          </>
        }
        className="pb-0"
      />
      <ScheduleTabs />
      {isLoading || !data ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <>
          <TeamsCard teams={data.teams} people={data.people} onEdit={setTeamDialog} />
          <PeopleCard teams={data.teams} departments={departments} people={data.people} onEdit={setPersonDialog} />
        </>
      )}
      {teamDialog && data && <TeamDialog team={teamDialog === 'new' ? null : teamDialog} people={data.people} onClose={() => setTeamDialog(null)} />}
      <ImportPeopleDialog open={importing} onOpenChange={setImporting} />
      <ImportScheduleDialog open={importingSchedule} onOpenChange={setImportingSchedule} />
      {personDialog && data && (
        <PersonDialog person={personDialog === 'new' ? null : personDialog} teams={data.teams} departments={departments} onClose={() => setPersonDialog(null)} />
      )}
    </div>
  )
}
