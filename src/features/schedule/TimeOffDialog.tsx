import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { validateTimeOff } from '@/data/api'
import type { ISODate, TimeOffType, User } from '@/data/types'
import { formatDate, todayISO } from '@/lib/dates'
import { useAddTimeOff, useRemoveTimeOff, useTimeOffFor } from './hooks'

const label = 'grid gap-1.5 text-sm font-medium'

export interface TimeOffDraft {
  userId: string
  start: ISODate
}

/**
 * Add PTO or comp time. Everyone can add their own. Managers can also pick
 * one of their people. Lists what is already on the calendar so it can be removed.
 */
export function TimeOffDialog({ draft, people, onClose }: { draft: TimeOffDraft | null; people: User[]; onClose: () => void }) {
  return (
    <Dialog open={!!draft} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-xl">
        {draft && <TimeOffForm key={`${draft.userId}-${draft.start}`} draft={draft} people={people} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function TimeOffForm({ draft, people, onClose }: { draft: TimeOffDraft; people: User[]; onClose: () => void }) {
  const add = useAddTimeOff()
  const remove = useRemoveTimeOff()
  const [userId, setUserId] = useState(draft.userId)
  const [type, setType] = useState<TimeOffType>('PTO')
  const [start, setStart] = useState<ISODate>(draft.start)
  const [end, setEnd] = useState<ISODate>(draft.start)
  const [note, setNote] = useState('')
  const { data: existing = [] } = useTimeOffFor(userId)
  const upcoming = existing.filter((t) => t.end >= todayISO())
  const person = people.find((p) => p.id === userId)
  const error = validateTimeOff({ type, start, end })

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        add.mutate(
          { userId, type, start, end, label: note || undefined },
          {
            onSuccess: (t) => {
              toast.success(`${type} added`, {
                description: `${person?.name ?? 'You'}, ${formatDate(t.start, 'MMM d')} to ${formatDate(t.end, 'MMM d')}`,
              })
              onClose()
            },
          },
        )
      }}
    >
      <DialogHeader>
        <DialogTitle className="font-display">Add time off</DialogTitle>
        <DialogDescription>It shows on the schedule right away and your manager gets a notice.</DialogDescription>
      </DialogHeader>
      {people.length > 1 && (
        <label className={label}>
          Person
          <NativeSelect value={userId} onChange={(e) => setUserId(e.target.value)} className="w-full">
            {people.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Type
          <NativeSelect value={type} onChange={(e) => setType(e.target.value as TimeOffType)} className="w-full">
            <NativeSelectOption value="PTO">PTO</NativeSelectOption>
            <NativeSelectOption value="Comp">Comp time</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className={label}>
          Label (optional)
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Family trip" />
        </label>
        <label className={label}>
          First day off
          <Input
            type="date"
            required
            value={start}
            onChange={(e) => {
              setStart(e.target.value)
              if (end < e.target.value) setEnd(e.target.value)
            }}
          />
        </label>
        <label className={label}>
          Last day off
          <Input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      {upcoming.length > 0 && (
        <section aria-label="Time off on the calendar" className="space-y-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Already on the calendar</h3>
          <ul className="divide-y rounded-lg border text-sm">
            {upcoming.map((t) => (
              <li key={t.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex-1 truncate">
                  {t.label}, {formatDate(t.start, 'MMM d')}
                  {t.end !== t.start && ` to ${formatDate(t.end, 'MMM d')}`}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={`Remove ${t.label} ${formatDate(t.start, 'MMM d')}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(t.id, { onSuccess: () => toast.success('Time off removed') })}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!!error || add.isPending} title={error ?? undefined}>
          Add time off
        </Button>
      </DialogFooter>
    </form>
  )
}
