import { ArrowLeft, Check, ListPlus, Plus, Send, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { newActionItem, type MinutesView } from '@/data/api'
import type { ActionItem } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useProjectTeam } from '@/features/risks/hooks'
import { useConvertAction, useDeleteMinutes, useMinutes, usePublishMinutes, useSaveMinutes } from './hooks'
import { MeetingViewSwitch } from './MeetingViewSwitch'
import { useCanEditProject } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '@/features/issues/ViewOnlyNote'
import { projectRefOf } from '@/lib/projectRef'

/** /projects/:projectId/meeting/minutes/:minutesId */
export function MinutesPage() {
  const { minutesId = '' } = useParams()
  const { data, isLoading } = useMinutes(minutesId)
  if (isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (!data) return <p className="text-sm text-muted-foreground">Minutes not found.</p>
  return <MinutesEditor key={`${data.id}-${data.updatedAt}`} minutes={data} />
}

function MinutesEditor({ minutes }: { minutes: MinutesView }) {
  const { data: team = [] } = useProjectTeam(minutes.projectId)
  const save = useSaveMinutes()
  const publish = usePublishMinutes()
  const convert = useConvertAction()
  const remove = useDeleteMinutes()
  const navigate = useNavigate()
  // Staff off the team read the minutes; only the team and leads change them
  const { data: canEdit = true } = useCanEditProject(minutes.projectId)
  const [title, setTitle] = useState(minutes.title)
  const [date, setDate] = useState(minutes.date)
  const [attendeeIds, setAttendeeIds] = useState(minutes.attendeeIds)
  const [guests, setGuests] = useState(minutes.guests.join(', '))
  const [notes, setNotes] = useState(minutes.notes)
  const [decisions, setDecisions] = useState<string[]>(minutes.decisions)
  const [actions, setActions] = useState<ActionItem[]>(minutes.actionItems.map(({ owner: _o, issue: _i, ...a }) => a))
  const [dirty, setDirty] = useState(false)
  const draft = minutes.status === 'draft'
  const people = team.filter((m) => m.role !== 'viewer')
  const issueFor = (id: string) => minutes.actionItems.find((a) => a.id === id)?.issue ?? null

  const touch =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v)
      setDirty(true)
    }
  const patch = () => ({
    title,
    date,
    attendeeIds,
    guests: guests
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean),
    notes,
    decisions: decisions.map((d) => d.trim()).filter(Boolean),
    actionItems: actions,
  })
  const persist = async () => {
    if (dirty) await save.mutateAsync({ id: minutes.id, patch: patch() })
  }
  const setAction = (id: string, p: Partial<ActionItem>) => touch(setActions)(actions.map((a) => (a.id === id ? { ...a, ...p } : a)))

  async function onSave() {
    await persist()
    toast.success('Minutes saved')
  }
  async function onPublish() {
    await save.mutateAsync({ id: minutes.id, patch: patch() })
    await publish.mutateAsync(minutes.id)
    toast.success('Minutes sent to everyone who attended')
  }
  async function onConvert(actionId: string) {
    try {
      await persist()
      const issue = await convert.mutateAsync({ minutesId: minutes.id, actionId })
      toast.success(`Added to the issue list as T-${String(issue.seq).padStart(4, '0')}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function onDelete() {
    await remove.mutateAsync(minutes.id)
    navigate('..', { relative: 'path' })
  }

  return (
    <div className="grid gap-4">
      <MeetingViewSwitch />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to={`/projects/${projectRefOf(minutes.projectId)}/meeting/minutes`}>
            <ArrowLeft /> All minutes
          </Link>
        </Button>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
          {draft && (
            <Button variant="ghost" onClick={onDelete}>
              <Trash2 /> Delete draft
            </Button>
          )}
          <Button variant="outline" onClick={onSave} disabled={!dirty || save.isPending}>
            Save
          </Button>
          <Button onClick={onPublish} disabled={publish.isPending}>
            <Send /> {draft ? 'Publish and send' : 'Send again'}
          </Button>
          </div>
        )}
      </div>
      {!canEdit && <ViewOnlyNote />}

      {!draft && minutes.publishedAt && (
        <p className="text-sm text-muted-foreground">
          Published {formatDate(minutes.publishedAt.slice(0, 10), 'EEEE, MMM d')} and sent to attendees.
        </p>
      )}

      <fieldset disabled={!canEdit} className="contents">
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
        <div className="grid gap-4">
          <Card className="gap-4 p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <div className="grid gap-1.5">
                <Label htmlFor="mm-title">Meeting</Label>
                <Input id="mm-title" value={title} onChange={(e) => touch(setTitle)(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mm-date">Date</Label>
                <Input id="mm-date" type="date" value={date} onChange={(e) => touch(setDate)(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mm-notes">Notes</Label>
              <Textarea
                id="mm-notes"
                rows={5}
                value={notes}
                onChange={(e) => touch(setNotes)(e.target.value)}
                placeholder="What was discussed, by area"
              />
            </div>
          </Card>

          <Card className="gap-3 p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">Decisions</div>
              <Button variant="ghost" size="sm" onClick={() => touch(setDecisions)([...decisions, ''])}>
                <Plus /> Add decision
              </Button>
            </div>
            {decisions.length === 0 && <p className="text-sm text-muted-foreground">No decisions recorded.</p>}
            {decisions.map((d, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  aria-label={`Decision ${i + 1}`}
                  value={d}
                  onChange={(e) => touch(setDecisions)(decisions.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove decision"
                  onClick={() => touch(setDecisions)(decisions.filter((_, j) => j !== i))}
                >
                  <X />
                </Button>
              </div>
            ))}
          </Card>

          <Card className="gap-0 py-0">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="text-sm font-semibold">Action items</div>
              <Button variant="ghost" size="sm" onClick={() => touch(setActions)([...actions, newActionItem()])}>
                <Plus /> Add action item
              </Button>
            </div>
            {actions.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No action items yet.</p>}
            <ul className="divide-y">
              {actions.map((a, i) => {
                const issue = issueFor(a.id)
                return (
                  <li key={a.id} className="grid gap-2 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        className="mt-2.5"
                        checked={a.done}
                        onCheckedChange={(v) => setAction(a.id, { done: v === true })}
                        aria-label={`Action item ${i + 1} done`}
                      />
                      <Input
                        aria-label={`Action item ${i + 1}`}
                        value={a.text}
                        onChange={(e) => setAction(a.id, { text: e.target.value })}
                        placeholder="Who does what"
                        className={cn(a.done && 'text-muted-foreground line-through')}
                      />
                      {!a.issueId && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Remove action item"
                          onClick={() => touch(setActions)(actions.filter((x) => x.id !== a.id))}
                        >
                          <X />
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-7">
                      <SearchSelect
                        size="sm"
                        aria-label="Owner"
                        value={a.ownerId ?? ''}
                        onChange={(e) => setAction(a.id, { ownerId: e.target.value || null })}
                      >
                        <SearchSelectOption value="">No owner</SearchSelectOption>
                        {people.map((m) => (
                          <SearchSelectOption key={m.userId} value={m.userId}>
                            {m.user.name}
                          </SearchSelectOption>
                        ))}
                      </SearchSelect>
                      <Input
                        type="date"
                        aria-label="Due"
                        className="h-8 w-40"
                        value={a.dueDate ?? ''}
                        onChange={(e) => setAction(a.id, { dueDate: e.target.value || null })}
                      />
                      {issue ? (
                        <Link
                          to={`/projects/${projectRefOf(minutes.projectId)}/issues/${issue.id}`}
                          className="ml-auto inline-flex items-center gap-2 text-sm font-medium text-div-blue-deep hover:underline dark:text-div-blue"
                        >
                          {issue.number} <StatusBadge status={issue.status} />
                        </Link>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="ml-auto"
                          onClick={() => onConvert(a.id)}
                          disabled={!a.text.trim() || convert.isPending}
                        >
                          <ListPlus /> Make it an issue
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>

        <Card className="gap-3 p-4">
          <div className="text-sm font-semibold">Attendees</div>
          <ul className="grid gap-1">
            {people.map((m) => {
              const on = attendeeIds.includes(m.userId)
              return (
                <li key={m.userId}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => touch(setAttendeeIds)(on ? attendeeIds.filter((x) => x !== m.userId) : [...attendeeIds, m.userId])}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60',
                      !on && 'text-muted-foreground',
                    )}
                  >
                    <UserAvatar user={m.user} className={cn('size-6 text-[10px]', !on && 'opacity-40')} />
                    <span className="flex-1 truncate">{m.user.name}</span>
                    {on && <Check className="size-4 text-div-blue-deep dark:text-div-blue" aria-hidden />}
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="grid gap-1.5">
            <Label htmlFor="mm-guests">Guests</Label>
            <Input id="mm-guests" value={guests} onChange={(e) => touch(setGuests)(e.target.value)} placeholder="GC superintendent, Owner rep" />
            <p className="text-xs text-muted-foreground">Separate with commas.</p>
          </div>
        </Card>
      </div>
      </fieldset>
    </div>
  )
}
