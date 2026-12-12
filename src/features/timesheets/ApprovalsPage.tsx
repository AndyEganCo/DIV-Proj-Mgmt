import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { canApproveTimesheets, getCurrentUser, weekStartOf, type ApprovalRow } from '@/data/api'
import { formatDate, shiftISO, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useApprovalQueue, useApproveTimesheet, useApproveTimesheets, useRemindTimesheets, useReturnTimesheet } from './hooks'
import { hrs, TimesheetStatusBadge, TimesheetTabs } from './parts'

/** Directors approve the week's timesheets, see who is late, and send reminders. */
export function ApprovalsPage() {
  const approver = canApproveTimesheets(getCurrentUser())
  const { data, isLoading } = useApprovalQueue()
  const [params] = useSearchParams()
  const focus = { person: params.get('person'), week: params.get('week') }
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [returning, setReturning] = useState<ApprovalRow | null>(null)
  const approveOne = useApproveTimesheet()
  const approveMany = useApproveTimesheets()
  const remind = useRemindTimesheets()

  const pending = useMemo(() => data?.pending ?? [], [data])
  const allSelected = pending.length > 0 && pending.every((p) => selected.has(p.id))
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  if (!approver)
    return (
      <div className="space-y-4">
        <PageHeader title="Timesheet approvals" actions={<TimesheetTabs />} />
        <p className="text-sm text-muted-foreground">Directors and admins approve timesheets.</p>
      </div>
    )

  const approveSelected = () => {
    const ids = pending.filter((p) => selected.has(p.id)).map((p) => p.id)
    approveMany.mutate(ids, {
      onSuccess: (n) => {
        toast.success(`Approved ${n} ${n === 1 ? 'timesheet' : 'timesheets'}`)
        setSelected(new Set())
      },
    })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Timesheet approvals"
        description="Submitted weeks next to what each person was booked for on the people board."
        actions={<TimesheetTabs />}
      />

      {isLoading || !data ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : (
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem]">
          <Card className="gap-0 py-0">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b px-4 py-3 [.border-b]:pb-3">
              <CardTitle className="text-base">Waiting for approval ({pending.length})</CardTitle>
              <Button onClick={approveSelected} disabled={selected.size === 0 || approveMany.isPending}>
                Approve selected{selected.size ? ` (${selected.size})` : ''}
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              {pending.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing waiting. Every submitted week is approved.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                        <th className="w-10 px-4 py-2">
                          <Checkbox
                            aria-label="Select all"
                            checked={allSelected}
                            onCheckedChange={(v) => setSelected(v ? new Set(pending.map((p) => p.id)) : new Set())}
                          />
                        </th>
                        <th className="px-2 py-2">Person</th>
                        <th className="px-2 py-2">Week</th>
                        <th className="px-2 py-2 text-right">Hours</th>
                        <th className="px-2 py-2 text-right">Booked</th>
                        <th className="hidden px-2 py-2 lg:table-cell">Breakdown</th>
                        <th className="px-4 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {pending.map((p) => {
                        const highlighted = focus.person === p.user.id && focus.week === p.weekStart
                        const gap = p.total - p.bookedHours
                        return (
                          <tr key={p.id} className={cn('align-top', highlighted && 'bg-div-blue/10')} data-testid="approval-row">
                            <td className="px-4 py-2.5">
                              <Checkbox aria-label={`Select ${p.user.name}`} checked={selected.has(p.id)} onCheckedChange={() => toggle(p.id)} />
                            </td>
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-2">
                                <UserAvatar user={p.user} className="size-7 text-[10px]" />
                                <div className="min-w-0">
                                  <div className="truncate font-medium">{p.user.name}</div>
                                  <div className="truncate text-xs text-muted-foreground">{p.user.title}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-2 py-2.5 whitespace-nowrap">{formatDate(p.weekStart, 'MMM d')}</td>
                            <td className="px-2 py-2.5 text-right font-semibold tabular-nums">
                              {hrs(p.total)}
                              {p.overtime && <div className="text-[11px] font-medium text-[#a35a00] dark:text-div-orange">Over 40</div>}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums">
                              {p.bookedHours ? hrs(p.bookedHours) : <span className="text-muted-foreground">-</span>}
                              {p.bookedHours > 0 && Math.abs(gap) >= 8 && (
                                <div className="text-[11px] text-muted-foreground">
                                  {gap > 0 ? '+' : ''}
                                  {hrs(gap)} vs booked
                                </div>
                              )}
                            </td>
                            <td className="hidden px-2 py-2.5 lg:table-cell">
                              <div className="flex flex-wrap gap-1">
                                {p.byProject.map((b, i) => (
                                  <span key={i} className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs whitespace-nowrap">
                                    <span className="font-medium">{b.project?.code ?? 'Internal'}</span>
                                    <span className="text-muted-foreground">{b.category}</span>
                                    <span className="tabular-nums">{hrs(b.hours)}</span>
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-2 text-right whitespace-nowrap">
                              <Button variant="ghost" size="sm" onClick={() => setReturning(p)}>
                                Return
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={approveOne.isPending}
                                onClick={() => approveOne.mutate(p.id, { onSuccess: () => toast.success(`Approved ${p.user.name}, ${hrs(p.total)} hours`) })}
                              >
                                Approve
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid h-fit gap-4 md:grid-cols-2 2xl:grid-cols-1">
            <Card className="h-fit gap-0 py-0">
              <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
                <CardTitle className="text-sm">Not submitted for {formatDate(shiftISO(weekStartOf(todayISO()), -7), 'MMM d')}</CardTitle>
              </CardHeader>
              {data.missing.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted-foreground">Everyone booked last week has submitted.</p>
              ) : (
                <>
                  <ul className="divide-y">
                    {data.missing.map((m) => (
                      <li key={m.user.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                        <UserAvatar user={m.user} className="size-6 text-[9px]" />
                        <span className="min-w-0 flex-1 truncate">{m.user.name}</span>
                        <TimesheetStatusBadge status={m.status} />
                      </li>
                    ))}
                  </ul>
                  <div className="border-t px-4 py-3">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={remind.isPending}
                      onClick={() =>
                        remind.mutate(
                          data.missing.map((m) => m.user.id),
                          { onSuccess: (n) => toast.success(`Reminder sent to ${n} ${n === 1 ? 'person' : 'people'} by Teams and email`) },
                        )
                      }
                    >
                      Send reminder
                    </Button>
                  </div>
                </>
              )}
            </Card>

            <Card className="h-fit gap-0 py-0">
              <CardHeader className="border-b px-4 py-3 [.border-b]:pb-3">
                <CardTitle className="text-sm">Recently decided</CardTitle>
              </CardHeader>
              <ul className="divide-y">
                {data.recent.slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      {r.user.name} <span className="text-muted-foreground">· {formatDate(r.weekStart, 'MMM d')}</span>
                    </span>
                    <span className="tabular-nums">{hrs(r.total)} h</span>
                    <TimesheetStatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
              <div className="border-t px-4 py-2 text-xs text-muted-foreground">
                Utilization from these hours is on the <Link to="/schedule/utilization" className="text-div-blue-deep underline-offset-2 hover:underline dark:text-div-blue">schedule</Link>.
              </div>
            </Card>
          </div>
        </div>
      )}

      <ReturnDialog row={returning} onClose={() => setReturning(null)} />
    </div>
  )
}

function ReturnDialog({ row, onClose }: { row: ApprovalRow | null; onClose: () => void }) {
  const [note, setNote] = useState('')
  const ret = useReturnTimesheet()
  return (
    <Dialog
      open={!!row}
      onOpenChange={(o) => {
        if (!o) {
          setNote('')
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Return timesheet</DialogTitle>
          <DialogDescription>
            {row?.user.name}, week of {formatDate(row?.weekStart, 'MMM d')}. They get your note in the app, by email and in Teams.
          </DialogDescription>
        </DialogHeader>
        <Textarea aria-label="What needs fixing" placeholder="What needs fixing" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!note.trim() || ret.isPending}
            onClick={() =>
              row &&
              ret.mutate(
                { id: row.id, note },
                {
                  onSuccess: () => {
                    toast.success(`Returned to ${row.user.name}`)
                    setNote('')
                    onClose()
                  },
                },
              )
            }
          >
            Return
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
