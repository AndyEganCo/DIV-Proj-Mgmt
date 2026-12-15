import { featureOn } from '@/app/features'
import { zodResolver } from '@hookform/resolvers/zod'
import { Mic } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectGroup, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { issueNumber, parseSpokenIssue, type NewAttachment, type ProjectSummary } from '@/data/api'
import { ISSUE_PRIORITIES } from '@/data/types'
import { todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { PhotoInput } from '../issue-photos/PhotoInput'
import { PhotoStrip } from '../issue-photos/IssuePhotos'
import { assigneeOptions } from '@/features/issues/assigneeOptions'
import { useUsers } from '@/features/issues/detail/hooks'
import { issuePeopleChoices } from '@/features/issues/people'
import { useCreateIssueWithPhotos, useFormProjects, useLocations, useLookup, useProjectMembers } from './hooks'
import { VoiceCapture } from './VoiceCapture'
import { emptyIssueForm, issueFormSchema, toNewIssue, type IssueFormValues } from './schema'
import { useTrackerBase } from '@/features/tracker/base'
import { projectRefOf } from '@/lib/projectRef'

const selectClass = 'h-10 w-full py-1.5 text-base md:h-9 md:text-sm'

const PRIORITY_DOT: Record<string, string> = {
  Critical: 'bg-div-red',
  High: 'bg-div-orange',
  Medium: 'bg-div-blue',
  Low: 'bg-muted-foreground/50',
}

function Field({
  label,
  htmlFor,
  error,
  children,
  className,
}: {
  label: string
  htmlFor: string
  error?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid gap-1.5 [&>[data-slot=search-select]]:w-full', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error && (
        <p id={`${htmlFor}-error`} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * New issue form. A centered dialog on desktop and a full screen sheet on a
 * phone, built so an installer can log an issue with a photo in under 30 seconds.
 */
export function NewIssueDialog({
  open,
  onOpenChange,
  projectId,
  initial,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId?: string
  /** Prefilled fields, e.g. the room from a QR label scan */
  initial?: Partial<IssueFormValues>
}) {
  const titleRef = useRef<HTMLInputElement | null>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          titleRef.current?.focus()
        }}
        className={cn(
          'flex max-h-[min(92dvh,900px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-2xl',
          // Phone: full screen sheet that follows the visible viewport when the keyboard opens
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
        )}
      >
        {/* Mounted only while open, so every open starts with a clean form */}
        <NewIssueForm projectId={projectId} initial={initial} titleRef={titleRef} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function NewIssueForm(props: { projectId?: string; initial?: Partial<IssueFormValues>; titleRef: React.RefObject<HTMLInputElement | null>; onDone: () => void }) {
  const { data: projects } = useFormProjects()
  if (!projects)
    return (
      <div className="grid gap-4 p-6" aria-busy>
        <DialogTitle className="sr-only">New issue</DialogTitle>
        <DialogDescription className="sr-only">Loading the form</DialogDescription>
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-24" />
      </div>
    )
  return <LoadedForm {...props} projects={projects} />
}

function LoadedForm({
  projectId,
  initial,
  titleRef,
  onDone,
  projects,
}: {
  projectId?: string
  initial?: Partial<IssueFormValues>
  titleRef: React.RefObject<HTMLInputElement | null>
  onDone: () => void
  projects: { mine: ProjectSummary[]; other: ProjectSummary[] }
}) {
  const navigate = useNavigate()
  const [photos, setPhotos] = useState<NewAttachment[]>([])
  const create = useCreateIssueWithPhotos()
  // Preselect the project in view, or the person's project when they are on only one
  const initialProject = projectId ?? (projects.mine.length === 1 ? projects.mine[0].id : '')
  const form = useForm<IssueFormValues>({ resolver: zodResolver(issueFormSchema), defaultValues: { ...emptyIssueForm(initialProject), ...initial } })
  const { register, handleSubmit, control, setValue, formState } = form
  const { errors } = formState
  const selectedProject = useWatch({ control, name: 'projectId' })

  useEffect(() => {
    titleRef.current?.focus()
  }, [titleRef])

  const { data: members = [] } = useProjectMembers(selectedProject)
  const { data: users = [] } = useUsers()
  const { data: locations = [] } = useLocations(selectedProject)
  const { data: systems = [] } = useLookup('system', selectedProject)
  const { data: areas = [] } = useLookup('activityArea', selectedProject)
  const allProjects = [...projects.mine, ...projects.other]
  const trackerBase = useTrackerBase()

  const onSubmit = handleSubmit(async (values) => {
    try {
      const { issue, failed } = await create.mutateAsync({ issue: toNewIssue(values), photos })
      const project = allProjects.find((p) => p.id === issue.projectId)
      const link = `${trackerBase}/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`
      onDone()
      toast.success(`${project?.code ?? ''} ${issueNumber(issue.seq)} logged`.trim(), {
        description: issue.title,
        action: { label: 'Open issue', onClick: () => navigate(link) },
      })
      if (failed.length)
        toast.error(`${failed.length === 1 ? 'One photo was' : `${failed.length} photos were`} not saved`, {
          description: 'Demo photo storage is full. Reset the demo data to free space.',
        })
    } catch (e) {
      toast.error('The issue was not saved', { description: e instanceof Error ? e.message : undefined })
    }
  })

  const [voice, setVoice] = useState(false)
  const [filledByVoice, setFilledByVoice] = useState<string[]>([])
  function applyVoice(transcript: string) {
    const got = parseSpokenIssue(transcript, {
      today: todayISO(),
      locations: selectedProject ? locations : [],
      systems,
      activityAreas: areas,
      people: members.map((m) => ({ id: m.user.id, name: m.user.name })),
    })
    const opts = { shouldDirty: true, shouldValidate: true }
    setValue('title', got.title, opts)
    setValue('description', got.description, opts)
    if (got.locationId) setValue('locationId', got.locationId, opts)
    if (got.system) setValue('system', got.system, opts)
    if (got.activityArea) setValue('activityArea', got.activityArea, opts)
    setValue('priority', got.priority, opts)
    if (got.dueDate) setValue('dueDate', got.dueDate, opts)
    if (got.assigneeId) setValue('assigneeId', got.assigneeId, opts)
    const LABEL: Record<string, string> = { title: 'title', locationId: 'room', system: 'system', activityArea: 'area', priority: 'priority', dueDate: 'due date', assigneeId: 'assignee' }
    setFilledByVoice(got.filled.map((f) => LABEL[f] ?? f))
    setVoice(false)
  }

  const titleField = register('title')
  // The pickers are controlled: they read the form value and write it back with setValue
  const picked = useWatch({ control })
  const pick = (name: 'projectId' | 'locationId' | 'system' | 'activityArea' | 'assigneeId', after?: () => void) => ({
    name,
    value: picked[name] ?? '',
    onValueChange: (v: string) => {
      setValue(name, v, { shouldDirty: true, shouldValidate: formState.isSubmitted })
      after?.()
    },
  })
  const choices = issuePeopleChoices(members.map((m) => m.user), users)

  return (
    <>
      <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-1.5">
            <DialogTitle className="font-display text-lg">New issue</DialogTitle>
            <DialogDescription>{featureOn('issuePhotos') ? 'Title is all you need. Add a photo and the rest if you have it.' : 'Title is all you need. Add the rest if you have it.'}</DialogDescription>
          </div>
          {!voice && featureOn('voiceIssue') && (
            <Button type="button" variant="outline" size="sm" className="mr-8 shrink-0" onClick={() => setVoice(true)}>
              <Mic /> Speak it
            </Button>
          )}
        </div>
      </DialogHeader>

      <form id="new-issue-form" onSubmit={onSubmit} noValidate className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
        <div className="grid gap-5">
          {voice && <VoiceCapture onUse={applyVoice} onClose={() => setVoice(false)} />}
          {filledByVoice.length > 0 && !voice && (
            <p className="-mt-2 text-xs text-muted-foreground">Filled from what you said: {filledByVoice.join(', ')}. Check it before you save.</p>
          )}
          <Field label="Project" htmlFor="ni-project" error={errors.projectId?.message}>
            <SearchSelect
              id="ni-project"
              className={selectClass}
              aria-invalid={!!errors.projectId}
              aria-describedby={errors.projectId ? 'ni-project-error' : undefined}
              {...pick('projectId', () => {
                setValue('locationId', '')
                setValue('assigneeId', '')
              })}
            >
              <SearchSelectOption value="">Pick a project</SearchSelectOption>
              {projects.mine.length ? (
                <SearchSelectGroup label="My projects">
                  {projects.mine.map((p) => (
                    <SearchSelectOption key={p.id} value={p.id} keywords={p.client?.name}>
                      {p.code} · {p.name}
                    </SearchSelectOption>
                  ))}
                </SearchSelectGroup>
              ) : null}
              {projects.other.length ? (
                <SearchSelectGroup label={projects.mine.length ? 'Other projects' : 'Projects'}>
                  {projects.other.map((p) => (
                    <SearchSelectOption key={p.id} value={p.id} keywords={p.client?.name}>
                      {p.code} · {p.name}
                    </SearchSelectOption>
                  ))}
                </SearchSelectGroup>
              ) : null}
            </SearchSelect>
          </Field>

          <Field label="Title" htmlFor="ni-title" error={errors.title?.message}>
            <Input
              id="ni-title"
              placeholder="Rack 2 rear door will not latch"
              autoComplete="off"
              enterKeyHint="next"
              aria-required
              aria-invalid={!!errors.title}
              aria-describedby={errors.title ? 'ni-title-error' : undefined}
              {...titleField}
              ref={(el) => {
                titleField.ref(el)
                titleRef.current = el
              }}
            />
          </Field>

          {featureOn('issuePhotos') && (
            <div className="grid gap-2">
              <span className="text-sm font-medium" id="ni-photos-label">
                Photos
              </span>
              <div aria-labelledby="ni-photos-label" role="group" className="grid gap-3">
                <PhotoInput startIndex={photos.length} onPhotos={(list) => setPhotos((prev) => [...prev, ...list])} />
                {photos.length > 0 && <PhotoStrip photos={photos} onRemove={(i) => setPhotos((prev) => prev.filter((_, j) => j !== i))} />}
              </div>
            </div>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Priority</legend>
            <Controller
              control={control}
              name="priority"
              render={({ field }) => (
                <div className="grid grid-cols-4 gap-1 rounded-full bg-muted p-1">
                  {ISSUE_PRIORITIES.map((p) => (
                    <label
                      key={p}
                      className={cn(
                        'flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-semibold text-muted-foreground transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50 sm:text-sm',
                        field.value === p && 'bg-background text-foreground shadow-sm',
                      )}
                    >
                      <input type="radio" name={field.name} value={p} checked={field.value === p} onChange={() => field.onChange(p)} className="sr-only" />
                      <span className={cn('size-2 rounded-full', PRIORITY_DOT[p])} aria-hidden />
                      {p}
                    </label>
                  ))}
                </div>
              )}
            />
          </fieldset>

          <Field label="Description" htmlFor="ni-description" error={errors.description?.message}>
            <Textarea id="ni-description" rows={3} placeholder="What you see, what you expected, and anything already tried" {...register('description')} />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Location" htmlFor="ni-location">
              <SearchSelect id="ni-location" className={selectClass} disabled={!selectedProject} {...pick('locationId')}>
                <SearchSelectOption value="">{locations.length ? 'No location' : 'No locations on this project'}</SearchSelectOption>
                {locations.map((l) => (
                  <SearchSelectOption key={l.id} value={l.id}>
                    {[l.building, l.floor, l.room].filter(Boolean).join(' · ')}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </Field>
            <Field label="System" htmlFor="ni-system">
              <SearchSelect id="ni-system" className={selectClass} {...pick('system')}>
                <SearchSelectOption value="">Not set</SearchSelectOption>
                {systems.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </Field>
            <Field label="Activity area" htmlFor="ni-area">
              <SearchSelect id="ni-area" className={selectClass} {...pick('activityArea')}>
                <SearchSelectOption value="">Not set</SearchSelectOption>
                {areas.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </Field>
            <Field label="Assignee" htmlFor="ni-assignee">
              <SearchSelect id="ni-assignee" className={selectClass} disabled={!selectedProject} {...pick('assigneeId')}>
                <SearchSelectOption value="">Unassigned</SearchSelectOption>
                {assigneeOptions(choices.team, choices.others)}
              </SearchSelect>
            </Field>
            <Field label="Due date" htmlFor="ni-due" error={errors.dueDate?.message}>
              <Input
                id="ni-due"
                type="date"
                aria-invalid={!!errors.dueDate}
                aria-describedby={errors.dueDate ? 'ni-due-error' : undefined}
                {...register('dueDate')}
              />
            </Field>
            <div className="flex items-center justify-between gap-3 self-end rounded-2xl border px-4 py-2.5">
              <Label htmlFor="ni-agenda" className="grid gap-0.5">
                <span>Meeting agenda</span>
                <span className="text-xs font-normal text-muted-foreground">Bring up at the next project meeting</span>
              </Label>
              <Controller
                control={control}
                name="meetingAgenda"
                render={({ field }) => <Switch id="ni-agenda" checked={field.value} onCheckedChange={field.onChange} />}
              />
            </div>
          </div>
        </div>
      </form>

      <DialogFooter className="flex-row gap-2 border-t bg-background px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" form="new-issue-form" className="flex-1 sm:flex-none" disabled={create.isPending}>
          {create.isPending ? 'Saving' : photos.length ? `Log issue with ${photos.length === 1 ? 'photo' : `${photos.length} photos`}` : 'Log issue'}
        </Button>
      </DialogFooter>
    </>
  )
}
