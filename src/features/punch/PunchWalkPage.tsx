import { Check, ChevronDown, ImageIcon, LoaderCircle, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { issueNumber, type NewAttachment } from '@/data/api'
import { ISSUE_PRIORITIES, type Id, type IssuePriority, type Location } from '@/data/types'
import { PhotoInput } from '@/features/issue-photos/PhotoInput'
import { useProject } from '@/features/projects/hooks'
import { cn } from '@/lib/utils'
import { useFinishPunchWalk, useLogPunchItem, usePunchRooms, usePunchSystems, usePunchTeam } from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const PRIORITY_DOT: Record<IssuePriority, string> = {
  Critical: 'bg-div-red',
  High: 'bg-div-orange',
  Medium: 'bg-div-blue',
  Low: 'bg-muted-foreground/50',
}

interface Logged {
  key: number
  title: string
  room: string
  hasPhoto: boolean
  state: 'saving' | 'saved' | 'failed'
  id?: Id
  number?: string
  photoSaved?: boolean
  /** Kept so a failed save can be retried as is */
  retry: () => void
}

interface Defaults {
  locationId: Id | ''
  priority: IssuePriority
  system: string
  assigneeId: Id | ''
}

const roomShort = (l: Location) => l.room

/**
 * /projects/:projectId/punch/walk: full screen field entry. Pick a room, type a
 * short title, snap a photo, next. Room, priority, system and assignee carry
 * over to the next item, so most items are a title and the Enter key.
 */
export function PunchWalkPage() {
  const projectId = useProjectId() ?? ''
  const { data: project, isLoading } = useProject(projectId)
  const { data: rooms } = usePunchRooms(projectId)

  if (isLoading || !rooms)
    return (
      <div className="grid gap-4 p-5" aria-busy>
        <Skeleton className="h-14 rounded-2xl" />
        <Skeleton className="h-10" />
        <Skeleton className="h-40 rounded-3xl" />
      </div>
    )
  if (!project) return <p className="p-6 text-sm">Project not found.</p>
  return <Walk projectId={projectId} code={project.code} name={project.name} rooms={rooms} />
}

function Walk({ projectId, code, name, rooms }: { projectId: Id; code: string; name: string; rooms: Location[] }) {
  const navigate = useNavigate()
  const titleRef = useRef<HTMLInputElement>(null)
  const keyRef = useRef(0)
  const [title, setTitle] = useState('')
  const [photo, setPhoto] = useState<NewAttachment | null>(null)
  const [defaults, setDefaults] = useState<Defaults>({ locationId: rooms[0]?.id ?? '', priority: 'Medium', system: '', assigneeId: '' })
  const [showDefaults, setShowDefaults] = useState(false)
  const [logged, setLogged] = useState<Logged[]>([])
  const [error, setError] = useState('')
  const { data: team = [] } = usePunchTeam(projectId)
  const { data: systems = [] } = usePunchSystems(projectId)
  const log = useLogPunchItem()
  const finish = useFinishPunchWalk()

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  const set = <K extends keyof Defaults>(k: K, v: Defaults[K]) => setDefaults((d) => ({ ...d, [k]: v }))
  const roomFor = (id: Id | '') => rooms.find((r) => r.id === id)
  const update = (key: number, patch: Partial<Logged>) => setLogged((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  function save(e?: React.FormEvent) {
    e?.preventDefault()
    const text = title.trim()
    if (!text) {
      setError('Type a short title first')
      titleRef.current?.focus()
      return
    }
    const key = ++keyRef.current
    const item = {
      projectId,
      title: text,
      locationId: defaults.locationId || null,
      priority: defaults.priority,
      system: defaults.system,
      assigneeId: defaults.assigneeId || null,
    }
    const shot = photo
    const run = () => {
      update(key, { state: 'saving' })
      // mutateAsync, not mutate: per call callbacks only fire for the latest call, and a walk overlaps saves
      log
        .mutateAsync({ item, photo: shot })
        .then(({ issue, photoSaved }) => update(key, { state: 'saved', id: issue.id, number: issueNumber(issue.seq), photoSaved }))
        .catch(() => update(key, { state: 'failed' }))
    }
    // Clear the form straight away so the next item can start while this one saves
    setLogged((list) => [{ key, title: text, room: roomFor(defaults.locationId)?.room ?? 'No room', hasPhoto: !!shot, state: 'saving', retry: run }, ...list])
    setTitle('')
    setPhoto(null)
    setError('')
    titleRef.current?.focus()
    run()
  }

  const saved = logged.filter((l) => l.state === 'saved')
  const saving = logged.some((l) => l.state === 'saving')
  const failed = logged.filter((l) => l.state === 'failed').length

  async function done() {
    if (saving) return
    const ids = saved.map((l) => l.id!)
    if (!ids.length) return navigate(`/projects/${projectRefOf(projectId)}/punch`)
    try {
      const { count, rooms: roomCount } = await finish.mutateAsync({ projectId, ids })
      toast.success(`${count} punch ${count === 1 ? 'item' : 'items'} logged across ${roomCount} ${roomCount === 1 ? 'room' : 'rooms'}`, {
        description: 'They are selected below, ready to assign.',
      })
      const lostPhotos = saved.filter((l) => l.hasPhoto && l.photoSaved === false).length
      if (lostPhotos)
        toast.error(`${lostPhotos === 1 ? 'One photo was' : `${lostPhotos} photos were`} not saved`, {
          description: 'Demo photo storage is full. Reset the demo data to free space.',
        })
      navigate(`/projects/${projectRefOf(projectId)}/punch?select=${ids.join(',')}`)
    } catch (e) {
      toast.error('The walk was not closed out', { description: e instanceof Error ? e.message : undefined })
    }
  }

  const assignee = team.find((m) => m.userId === defaults.assigneeId)?.user.name
  const summary = [defaults.priority, defaults.system || null, assignee ?? 'Unassigned'].filter(Boolean).join(' · ')

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Top bar */}
      <header className="sticky top-0 z-20 bg-div-hero px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white shadow-md">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <Button asChild variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white">
            <Link to={`/projects/${projectRefOf(projectId)}/punch`} aria-label="Leave punch walk">
              <X />
            </Link>
          </Button>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="font-display text-base font-bold">
              Punch walk
            </div>
            <div className="truncate text-xs text-div-lavender/80">
              {code} · {name}
            </div>
          </div>
          <div className="text-right" aria-live="polite">
            <div className="font-display text-xl leading-none font-bold">{saved.length}</div>
            <div className="text-[10px] tracking-wider text-div-lavender/70 uppercase">logged</div>
          </div>
          <Button
            variant="secondary"
            className="ml-1 bg-white text-div-navy hover:bg-white/90"
            onClick={() => void done()}
            disabled={saving || finish.isPending}
          >
            {saving ? 'Saving' : 'Finish'}
          </Button>
        </div>

        {/* Room picker. One tap to switch, and the room sticks for the next item */}
        <div className="mx-auto mt-3 max-w-2xl">
          <div role="radiogroup" aria-label="Room" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {rooms.map((r) => {
              const active = defaults.locationId === r.id
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    set('locationId', r.id)
                    titleRef.current?.focus()
                  }}
                  className={cn(
                    'shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold whitespace-nowrap ring-1 ring-white/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-div-blue',
                    active ? 'bg-div-blue text-div-navy ring-div-blue' : 'bg-white/10 text-white hover:bg-white/15',
                  )}
                >
                  {roomShort(r)}
                </button>
              )
            })}
            <button
              type="button"
              role="radio"
              aria-checked={defaults.locationId === ''}
              onClick={() => set('locationId', '')}
              className={cn(
                'shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold whitespace-nowrap ring-1 ring-white/20',
                defaults.locationId === '' ? 'bg-div-blue text-div-navy' : 'bg-white/10 text-white/80',
              )}
            >
              No room
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-4">
        <form onSubmit={save} noValidate className="rounded-3xl border bg-card p-4 shadow-sm sm:p-5">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <Label htmlFor="pw-title" className="text-sm">
              What needs fixing
            </Label>
            <span className="truncate text-xs text-muted-foreground">{roomFor(defaults.locationId)?.building ?? 'No room'}</span>
          </div>
          <Input
            id="pw-title"
            ref={titleRef}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError('')
            }}
            placeholder="Wall plate 4 missing label"
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="send"
            aria-invalid={!!error}
            aria-describedby={error ? 'pw-title-error' : undefined}
            className="h-12 rounded-2xl text-base"
          />
          {error && (
            <p id="pw-title-error" className="mt-1.5 text-xs font-medium text-destructive">
              {error}
            </p>
          )}

          <div className="mt-3 flex items-center gap-3">
            {photo ? (
              <div className="relative">
                <img src={photo.url} alt="Photo for this item" className="size-16 rounded-xl border object-cover" />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  aria-label="Remove photo"
                  className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-div-navy text-white shadow ring-2 ring-background"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}
            <PhotoInput size="sm" startIndex={logged.length} onPhotos={(list) => setPhoto(list[0] ?? null)} />
          </div>

          <button
            type="button"
            onClick={() => setShowDefaults((s) => !s)}
            aria-expanded={showDefaults}
            aria-controls="pw-defaults"
            className="mt-4 flex w-full items-center justify-between gap-2 rounded-2xl bg-muted/60 px-3.5 py-2.5 text-left text-sm"
          >
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">Carries over to the next item</span>
              <span className="block truncate font-medium">{summary}</span>
            </span>
            <ChevronDown className={cn('size-4 shrink-0 transition-transform', showDefaults && 'rotate-180')} />
          </button>

          {showDefaults && (
            <div id="pw-defaults" className="mt-3 grid gap-4">
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Priority</legend>
                <div className="grid grid-cols-4 gap-1 rounded-full bg-muted p-1">
                  {ISSUE_PRIORITIES.map((p) => (
                    <label
                      key={p}
                      className={cn(
                        'flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-1 py-1.5 text-xs font-semibold text-muted-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50 sm:text-sm',
                        defaults.priority === p && 'bg-background text-foreground shadow-sm',
                      )}
                    >
                      <input type="radio" name="pw-priority" value={p} checked={defaults.priority === p} onChange={() => set('priority', p)} className="sr-only" />
                      <span className={cn('size-2 rounded-full', PRIORITY_DOT[p])} aria-hidden />
                      {p}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5 [&>[data-slot=search-select]]:w-full">
                  <Label htmlFor="pw-system">System</Label>
                  <SearchSelect id="pw-system" className="h-10 w-full text-base md:text-sm" value={defaults.system} onChange={(e) => set('system', e.target.value)}>
                    <SearchSelectOption value="">Not set</SearchSelectOption>
                    {systems.map((s) => (
                      <SearchSelectOption key={s} value={s}>
                        {s}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </div>
                <div className="grid gap-1.5 [&>[data-slot=search-select]]:w-full">
                  <Label htmlFor="pw-assignee">Assignee</Label>
                  <SearchSelect
                    id="pw-assignee"
                    className="h-10 w-full text-base md:text-sm"
                    value={defaults.assigneeId}
                    onChange={(e) => set('assigneeId', e.target.value)}
                  >
                    <SearchSelectOption value="">Assign later</SearchSelectOption>
                    {team.map((m) => (
                      <SearchSelectOption key={m.userId} value={m.userId}>
                        {m.user.name}
                      </SearchSelectOption>
                    ))}
                  </SearchSelect>
                </div>
              </div>
            </div>
          )}

          <Button type="submit" size="lg" className="mt-4 h-12 w-full text-base">
            <Check /> Save and next
          </Button>
        </form>

        <section className="mt-6" aria-labelledby="pw-logged">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 id="pw-logged" className="font-display text-sm font-bold">
              This walk
            </h2>
            {failed > 0 && (
              <span className="text-xs font-medium text-div-red" role="alert">
                {failed} not saved
              </span>
            )}
          </div>
          {logged.length === 0 ? (
            <p className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Items you log show up here. Type a title and press Enter.
            </p>
          ) : (
            <ol className="divide-y rounded-2xl border bg-card">
              {logged.map((l) => (
                <li key={l.key} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full',
                      l.state === 'saved' && 'bg-div-capri/15 text-div-capri',
                      l.state === 'saving' && 'bg-muted text-muted-foreground',
                      l.state === 'failed' && 'bg-div-red/15 text-div-red',
                    )}
                    aria-label={l.state === 'saved' ? 'Saved' : l.state === 'saving' ? 'Saving' : 'Not saved'}
                  >
                    {l.state === 'saved' ? <Check className="size-4" /> : l.state === 'saving' ? <LoaderCircle className="size-4 animate-spin" /> : <X className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{l.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {l.number ? `${code} ${l.number} · ` : ''}
                      {l.room}
                    </div>
                  </div>
                  {l.hasPhoto && <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-label="Has photo" />}
                  {l.state === 'failed' && (
                    <Button type="button" size="sm" variant="outline" onClick={l.retry}>
                      <RotateCcw /> Retry
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </div>
  )
}
