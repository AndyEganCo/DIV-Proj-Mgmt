import { useQuery } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { HOLIDAY_SET_LABEL, listHolidays, removeHoliday, saveHoliday, type HolidayInput, type HolidaySet } from '@/data/api'
import type { TimeOff } from '@/data/types'
import { useAdminAction } from '@/features/admin/hooks'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'

const SETS: HolidaySet[] = ['US', 'IN']

/** Company holidays per calendar. Everyone on that calendar is off, and the schedule skips the days. */
export function HolidaysTab() {
  const [set, setSet] = useState<HolidaySet>('US')
  const [showPast, setShowPast] = useState(false)
  const [editing, setEditing] = useState<TimeOff | 'new' | null>(null)
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'holidays', set], queryFn: () => listHolidays(set) })
  const remove = useAdminAction(removeHoliday, () => 'Holiday removed')
  const today = todayISO()
  const shown = (data ?? []).filter((h) => showPast || h.end >= today)
  const past = (data ?? []).length - shown.length

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Company holidays</CardTitle>
        <CardDescription>Everyone on a holiday calendar gets these days off. The schedule and capacity skip them.</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            Add holiday
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 px-0 sm:px-6">
        <div className="mx-4 flex flex-wrap items-center gap-3 sm:mx-0">
          <div role="group" aria-label="Holiday calendar" className="flex w-fit rounded-lg border p-0.5">
            {SETS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={set === s}
                onClick={() => setSet(s)}
                className={cn(
                  'rounded-md px-3 py-1 text-sm font-medium text-muted-foreground hover:text-foreground',
                  set === s && 'bg-div-navy text-white hover:text-white dark:bg-accent',
                )}
              >
                {HOLIDAY_SET_LABEL[s]}
              </button>
            ))}
          </div>
          {(past > 0 || showPast) && (
            <button type="button" className="text-sm text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => setShowPast(!showPast)}>
              {showPast ? 'Hide past holidays' : `Show ${past} past`}
            </button>
          )}
        </div>
        {isLoading ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : (
          <Table aria-label={`${HOLIDAY_SET_LABEL[set]} holidays`}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-2">Holiday</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="w-20">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((h) => (
                <TableRow key={h.id}>
                  <TableCell className="pl-4 font-medium whitespace-normal sm:pl-2">{h.label}</TableCell>
                  <TableCell className="font-mono text-sm">
                    {formatDate(h.start, 'EEE MMM d, yyyy')}
                    {h.end !== h.start && ` to ${formatDate(h.end, 'EEE MMM d')}`}
                  </TableCell>
                  <TableCell className="pr-4 sm:pr-2">
                    <div className="flex justify-end gap-0.5">
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${h.label}`} onClick={() => setEditing(h)}>
                        <Pencil />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Remove ${h.label}`} disabled={remove.isPending} onClick={() => remove.mutate([h.id])}>
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                    No upcoming holidays on this calendar.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {editing && <HolidayDialog holiday={editing === 'new' ? null : editing} set={set} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function HolidayDialog({ holiday, set, onClose }: { holiday: TimeOff | null; set: HolidaySet; onClose: () => void }) {
  const [form, setForm] = useState<HolidayInput>({
    holidaySet: (holiday?.holidaySet as HolidaySet | null) ?? set,
    label: holiday?.label ?? '',
    start: holiday?.start ?? '',
    end: holiday?.end ?? '',
  })
  const save = useAdminAction((input: HolidayInput) => saveHoliday(input, holiday?.id), (h) => `Saved ${h.label}`)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{holiday ? `Edit ${holiday.label}` : `Add a ${HOLIDAY_SET_LABEL[form.holidaySet]} holiday`}</DialogTitle>
          <DialogDescription>Everyone on the {HOLIDAY_SET_LABEL[form.holidaySet]} calendar gets these days off.</DialogDescription>
        </DialogHeader>
        <form
          id="holiday-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([{ ...form, end: form.end || form.start }], { onSuccess: onClose })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="holiday-name">Name</Label>
            <Input id="holiday-name" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Thanksgiving" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="holiday-start">First day</Label>
              <Input id="holiday-start" type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="holiday-end">Last day</Label>
              <Input id="holiday-end" type="date" value={form.end} min={form.start} onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </div>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="holiday-form" disabled={save.isPending}>
            Save holiday
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
