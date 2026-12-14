import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { AUDIT_AREA_LABEL, AUDIT_PAGE, listAuditLog, type AuditArea } from '@/data/api'
import { formatDateTime } from '@/lib/dates'

const ACTION_LABEL = { added: 'added', changed: 'changed', removed: 'removed' } as const

/** Every admin change, newest first. The database writes the log; nobody can edit it. */
export function AuditTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ['admin', 'audit'], queryFn: listAuditLog })
  const [area, setArea] = useState<AuditArea | ''>('')
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data ?? []).filter(
      (e) => (!area || e.area === area) && (!s || [e.actorName, e.subject, ...e.changes].some((t) => t.toLowerCase().includes(s))),
    )
  }, [data, area, q])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Audit log</CardTitle>
        <CardDescription>
          Changes to people, roles, sign in, teams, projects, project teams, holidays, views and lists, newest first. The database writes this log and
          nobody can change it. Issue history lives on each issue.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the log" aria-label="Search the log" className="pl-9" />
          </div>
          <NativeSelect aria-label="Area" value={area} onChange={(e) => setArea(e.target.value as AuditArea | '')}>
            <NativeSelectOption value="">All areas</NativeSelectOption>
            {(Object.keys(AUDIT_AREA_LABEL) as AuditArea[]).map((a) => (
              <NativeSelectOption key={a} value={a}>
                {AUDIT_AREA_LABEL[a]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {isLoading ? (
          <Skeleton className="h-48 rounded-lg" />
        ) : error ? (
          <p className="text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Could not load the audit log'}</p>
        ) : (
          <ol aria-label="Audit log" className="divide-y rounded-lg border">
            {shown.map((e) => (
              <li key={e.id} className="grid gap-0.5 px-3 py-2.5 text-sm sm:grid-cols-[10rem_1fr]">
                <div className="font-mono text-xs text-muted-foreground sm:pt-0.5">{formatDateTime(e.at)}</div>
                <div className="min-w-0">
                  <div>
                    <span className="font-medium">{e.actorName}</span> {ACTION_LABEL[e.action]} <span className="font-medium">{e.subject}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{AUDIT_AREA_LABEL[e.area]}</span>
                  </div>
                  {e.changes.length > 0 && (
                    <ul className="mt-0.5 text-xs text-muted-foreground">
                      {e.changes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing here yet.</li>}
          </ol>
        )}
        {(data?.length ?? 0) >= AUDIT_PAGE && <p className="text-xs text-muted-foreground">Showing the latest {AUDIT_PAGE} changes.</p>}
      </CardContent>
    </Card>
  )
}
