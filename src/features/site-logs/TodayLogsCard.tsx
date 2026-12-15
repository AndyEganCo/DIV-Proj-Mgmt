import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useMyTodaySiteLogs } from './hooks'
import { LogStatusBadge, TodayLogButton } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/** Home page card for install leads and installers: today's log on each project with a crew on site */
export function TodayLogsCard() {
  const { data: rows = [] } = useMyTodaySiteLogs()
  if (rows.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-display">Today's daily logs</CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        {rows.map((r) => (
          <div key={r.projectId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <div className="min-w-0 flex-1">
              <Link to={`/projects/${projectRefOf(r.projectId)}/logs`} className="text-sm font-medium hover:underline">
                {r.name}
              </Link>
              <div className="text-xs text-muted-foreground">{r.code}</div>
            </div>
            {r.status && <LogStatusBadge status={r.status} />}
            {r.status === 'signed' ? (
              <Link to={`/projects/${projectRefOf(r.projectId)}/logs/${r.logId}`} className="text-sm text-div-blue-deep hover:underline dark:text-div-blue">
                View
              </Link>
            ) : (
              <TodayLogButton projectId={r.projectId} label={r.status === 'draft' ? 'Finish log' : 'Start log'} variant="outline" size="sm" />
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
