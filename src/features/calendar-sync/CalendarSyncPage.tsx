import { useState } from 'react'
import { CalendarPlus, Check, Copy, Download, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  applyCalendarPreset,
  CATEGORY_INFO,
  deleteCalendar,
  getCalendarIcs,
  PRESETS,
  resetCalendarLinks,
  saveCalendar,
  validateCalendar,
  type CalendarPreset,
  type CalendarView,
} from '@/data/api'
import { CALENDAR_CATEGORIES, type CalendarCategory } from '@/data/types'
import { formatDate, todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { downloadText, useCalendarAction, useMyCalendars } from './hooks'

type Editing = { id?: string; name: string; categories: CalendarCategory[] } | null

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

async function download(target: Parameters<typeof getCalendarIcs>[0]) {
  try {
    const { fileName, ics } = await getCalendarIcs(target)
    downloadText(fileName, ics)
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Could not build the calendar file')
  }
}

/**
 * My calendars: pick which parts of your schedule go to Outlook or Google.
 * Each category can go on its own or be grouped with others into one calendar.
 */
export function CalendarSyncPage() {
  const { data, isLoading } = useMyCalendars()
  const [editing, setEditing] = useState<Editing>(null)
  const remove = useCalendarAction(deleteCalendar, () => 'Calendar removed. Its link stops updating.')
  const preset = useCalendarAction(applyCalendarPreset, () => 'Calendars updated')
  const reset = useCalendarAction(resetCalendarLinks, () => 'New links made. Subscribe again with the new links.')

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="My calendars"
        highlight="calendars"
        description="Send your schedule to Outlook or Google. Group categories into one calendar, or give each one its own."
        actions={
          <Button onClick={() => setEditing({ name: '', categories: [] })} disabled={!data}>
            <Plus /> New calendar
          </Button>
        }
      />

      <section aria-labelledby="cats" className="space-y-3">
        <h2 id="cats" className="font-display text-base font-semibold">
          Your schedule
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CALENDAR_CATEGORIES.map((c) => (
            <div key={c} className="flex flex-col gap-2 rounded-2xl border bg-card p-4" data-testid="calendar-category">
              <div className="flex items-start justify-between gap-2">
                <div className="font-display text-sm font-semibold">{CATEGORY_INFO[c].label}</div>
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {isLoading ? '...' : plural(data?.counts[c] ?? 0, 'event')}
                </span>
              </div>
              <p className="flex-1 text-xs text-muted-foreground">{CATEGORY_INFO[c].blurb}</p>
              <Button variant="ghost" size="sm" className="w-fit" onClick={() => download({ category: c })} aria-label={`Download ${CATEGORY_INFO[c].label} only`}>
                <Download /> Send on its own
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="mine" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="mine" className="font-display text-base font-semibold">
            Your calendars
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Start from a layout">
            <span className="text-muted-foreground">Start from</span>
            {(Object.keys(PRESETS) as CalendarPreset[]).map((p) => (
              <Button key={p} variant="outline" size="sm" disabled={preset.isPending} onClick={() => preset.mutate([p])}>
                {PRESETS[p].label}
              </Button>
            ))}
          </div>
        </div>

        {isLoading && <Skeleton className="h-40 rounded-2xl" />}
        {data && data.calendars.length === 0 && (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No calendars yet. Start from a layout above or make a new calendar.
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {data?.calendars.map((cal) => (
            <CalendarCard
              key={cal.id}
              cal={cal}
              onEdit={() => setEditing({ id: cal.id, name: cal.name, categories: cal.categories })}
              onDelete={() => remove.mutate([cal.id])}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="how" className="grid gap-4 rounded-3xl border bg-card p-5 md:grid-cols-2 md:p-6">
        <h2 id="how" className="font-display text-base font-semibold md:col-span-2">
          How to subscribe
        </h2>
        <div className="space-y-1.5 text-sm">
          <div className="font-semibold">Outlook</div>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Copy a calendar link above.</li>
            <li>In Outlook, open Calendar, then Add calendar, then Subscribe from web.</li>
            <li>Paste the link, name it, and pick a color. Outlook checks for changes every few hours.</li>
          </ol>
        </div>
        <div className="space-y-1.5 text-sm">
          <div className="font-semibold">Google Calendar</div>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Copy a calendar link above.</li>
            <li>In Google Calendar, click the plus next to Other calendars, then From URL.</li>
            <li>Paste the link and click Add calendar. Google refreshes it about twice a day.</li>
          </ol>
        </div>
        <p className="text-xs text-muted-foreground md:col-span-2">
          Links work like a password: anyone with one can see that calendar. In this demo the links are not live yet, so use Download to import a
          copy. When the hub moves to Microsoft sign in, these links will update on their own.
        </p>
        <div className="md:col-span-2">
          <Button variant="outline" size="sm" disabled={reset.isPending} onClick={() => reset.mutate([])}>
            <KeyRound /> Reset my links
          </Button>
        </div>
      </section>

      <CalendarDialog editing={editing} onClose={() => setEditing(null)} counts={data?.counts} />
    </div>
  )
}

function CalendarCard({ cal, onEdit, onDelete }: { cal: CalendarView; onEdit: () => void; onDelete: () => void }) {
  const [copied, setCopied] = useState(false)
  const today = todayISO()
  const upcoming = cal.events.filter((e) => e.end >= today).slice(0, 3)

  async function copy() {
    try {
      await navigator.clipboard.writeText(cal.subscribeUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy. Select the link and copy it.')
    }
  }

  return (
    <article className="flex flex-col gap-3 rounded-3xl border bg-card p-5" aria-label={cal.name} data-testid="personal-calendar">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-display text-lg font-semibold">{cal.name}</h3>
          <div className="text-xs text-muted-foreground">
            {plural(cal.events.length, 'event')}, {!upcoming.length ? 'none coming up' : upcoming[0].start <= today ? 'one on now' : `next on ${formatDate(upcoming[0].start, 'MMM d')}`}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" aria-label={`Edit ${cal.name}`} onClick={onEdit}>
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Remove ${cal.name}`} onClick={onDelete}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {cal.categories.map((c) => (
          <span key={c} className="rounded-full bg-div-lavender/60 px-2.5 py-0.5 text-xs font-medium text-div-navy dark:bg-white/10 dark:text-white">
            {CATEGORY_INFO[c].label}
          </span>
        ))}
      </div>

      {upcoming.length > 0 && (
        <ul className="space-y-1 text-sm">
          {upcoming.map((e) => (
            <li key={e.uid} className="flex gap-3">
              <span className="w-28 shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {e.start === e.end ? formatDate(e.start, 'MMM d') : `${formatDate(e.start, 'MMM d')} to ${formatDate(e.end, 'MMM d')}`}
              </span>
              <span className="min-w-0 truncate">{e.title}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-col gap-2 sm:flex-row">
        <Input readOnly value={cal.subscribeUrl} aria-label={`${cal.name} subscribe link`} className="rounded-full text-xs" onFocus={(e) => e.target.select()} />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={copy} aria-label={`Copy ${cal.name} link`}>
            {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy link'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => download({ calendarId: cal.id })} aria-label={`Download ${cal.name}`}>
            <Download /> .ics
          </Button>
        </div>
      </div>
    </article>
  )
}

function CalendarDialog({ editing, onClose, counts }: { editing: Editing; onClose: () => void; counts?: Record<CalendarCategory, number> }) {
  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{editing && <CalendarForm key={editing.id ?? 'new'} initial={editing} onDone={onClose} counts={counts} />}</DialogContent>
    </Dialog>
  )
}

function CalendarForm({ initial, onDone, counts }: { initial: NonNullable<Editing>; onDone: () => void; counts?: Record<CalendarCategory, number> }) {
  const [name, setName] = useState(initial.name)
  const [categories, setCategories] = useState<CalendarCategory[]>(initial.categories)
  const [touched, setTouched] = useState(false)
  const save = useCalendarAction(saveCalendar, (c) => `${c.name} saved`)
  const error = validateCalendar({ name, categories })

  const toggle = (c: CalendarCategory, on: boolean) => setCategories((list) => (on ? [...list, c] : list.filter((x) => x !== c)))

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        setTouched(true)
        if (error) return
        save.mutate([{ id: initial.id, name, categories }], { onSuccess: onDone })
      }}
    >
      <DialogHeader>
        <DialogTitle>{initial.id ? 'Edit calendar' : 'New calendar'}</DialogTitle>
        <DialogDescription>Pick what goes on this calendar. One category on its own works too.</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="cal-name">Name</Label>
        <Input id="cal-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Div travel" />
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">Categories</legend>
        {CALENDAR_CATEGORIES.map((c) => (
          <label key={c} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3', categories.includes(c) && 'border-div-blue')}>
            <Checkbox checked={categories.includes(c)} onCheckedChange={(v) => toggle(c, v === true)} aria-label={CATEGORY_INFO[c].label} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 text-sm font-medium">
                {CATEGORY_INFO[c].label}
                {counts && <span className="text-xs font-normal text-muted-foreground tabular-nums">{counts[c]}</span>}
              </span>
              <span className="block text-xs text-muted-foreground">{CATEGORY_INFO[c].blurb}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {touched && error && (
        <p role="alert" className="text-sm text-div-red">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          <CalendarPlus /> Save calendar
        </Button>
      </DialogFooter>
    </form>
  )
}
