import { featureOn } from '@/app/features'
import { Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Switch } from '@/components/ui/switch'
import { updateIssue } from '@/data/api'
import type { User } from '@/data/types'
import { cn } from '@/lib/utils'
import { SupersededRevisionHint } from '@/features/documents/SupersededRevisionHint'
import { useAction, useLocations, useLookup, useRevisionOptions, type IssueDetailData } from './hooks'
import { BlurSaveTextarea, FieldLabel } from './parts'
import { assigneeOptions } from '../assigneeOptions'
import { issuePeopleChoices } from '../people'

function Row({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
      {children}
    </div>
  )
}

/** Select over a list of strings that still shows a value no longer on the list. */
function LookupSelect({ id, value, options, onChange }: { id: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const all = value && !options.includes(value) ? [value, ...options] : options
  return (
    <SearchSelect id={id} size="sm" value={value} onChange={(e) => onChange(e.target.value)} className="w-full">
      <SearchSelectOption value="">None</SearchSelectOption>
      {all.map((o) => (
        <SearchSelectOption key={o} value={o}>
          {o}
        </SearchSelectOption>
      ))}
    </SearchSelect>
  )
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim().toLowerCase()
    if (t && !tags.includes(t)) onChange([...tags, t])
    setDraft('')
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span
          key={t}
          className={cn(
            'inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-xs font-semibold',
            t.startsWith('blocking') ? 'bg-div-red/15 text-div-red' : 'bg-secondary text-secondary-foreground',
          )}
        >
          {t}
          <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))} className="rounded-full p-0.5 hover:bg-foreground/10">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <form
        className="flex items-center"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Input aria-label="Add tag" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add tag" className="h-7 w-28 rounded-full px-3 text-xs" />
        <button type="submit" aria-label="Add tag" className="sr-only">
          <Plus />
        </button>
      </form>
    </div>
  )
}

export function IssueFields({ detail, team, users = [] }: { detail: IssueDetailData; team: User[]; users?: User[] }) {
  const { issue } = detail
  const ownerChoices = issuePeopleChoices(team, users)
  const ownerKnown = [...ownerChoices.team, ...ownerChoices.others].some((u) => u.id === issue.ownerPmId)
  const pid = issue.projectId
  const update = useAction(updateIssue)
  const patch = (p: Parameters<typeof updateIssue>[1]) => update.mutate([issue.id, p])
  const { data: areas = [] } = useLookup('activityArea', pid)
  const { data: systems = [] } = useLookup('system', pid)
  const { data: reasons = [] } = useLookup('reason', pid)
  const { data: locations = [] } = useLocations(pid)
  const { data: revisions = [] } = useRevisionOptions(pid)

  return (
    <Card className="gap-4 rounded-3xl [&_[data-slot=search-select]]:w-full">
      <CardHeader>
        <CardTitle className="font-display">Details</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Row label="Activity area" htmlFor="f-area">
          <LookupSelect id="f-area" value={issue.activityArea} options={areas} onChange={(activityArea) => patch({ activityArea })} />
        </Row>
        <Row label="System" htmlFor="f-system">
          <LookupSelect id="f-system" value={issue.system} options={systems} onChange={(system) => patch({ system })} />
        </Row>
        <Row label="Reason" htmlFor="f-reason">
          <LookupSelect id="f-reason" value={issue.reason} options={reasons} onChange={(reason) => patch({ reason })} />
        </Row>
        <Row label="Location" htmlFor="f-location">
          <SearchSelect id="f-location" size="sm" value={issue.locationId ?? ''} onChange={(e) => patch({ locationId: e.target.value || null })} className="w-full">
            <SearchSelectOption value="">None</SearchSelectOption>
            {locations.map((l) => (
              <SearchSelectOption key={l.id} value={l.id}>
                {l.building}, {l.room}
              </SearchSelectOption>
            ))}
          </SearchSelect>
        </Row>
        <Row label="Start" htmlFor="f-start">
          <Input id="f-start" type="date" value={issue.startDate ?? ''} onChange={(e) => patch({ startDate: e.target.value || null })} className="h-8 text-sm" />
        </Row>
        <Row label="Owner" htmlFor="f-owner">
          <SearchSelect id="f-owner" size="sm" value={issue.ownerPmId} onChange={(e) => patch({ ownerPmId: e.target.value })} className="w-full">
            {!ownerKnown && <SearchSelectOption value={issue.ownerPmId}>{users.find((u) => u.id === issue.ownerPmId)?.name ?? 'Former team member'}</SearchSelectOption>}
            {assigneeOptions(ownerChoices.team, ownerChoices.others)}
          </SearchSelect>
        </Row>
        <Row label="Next step" htmlFor="f-next" className="col-span-2">
          <BlurSaveTextarea key={issue.nextStep} id="f-next" value={issue.nextStep} onSave={(nextStep) => patch({ nextStep })} placeholder="What happens next, and who does it" />
        </Row>
        {featureOn('documents') && (
          <Row label="Found on drawing" htmlFor="f-rev" className="col-span-2">
            <SearchSelect id="f-rev" size="sm" value={issue.documentRevisionId ?? ''} onChange={(e) => patch({ documentRevisionId: e.target.value || null })} className="w-full">
              <SearchSelectOption value="">Not linked to a drawing</SearchSelectOption>
              {revisions.map((r) => (
                <SearchSelectOption key={r.id} value={r.id}>
                  {r.label}
                </SearchSelectOption>
              ))}
            </SearchSelect>
            <SupersededRevisionHint revisionId={issue.documentRevisionId} />
          </Row>
        )}
        <Row label="Tags" className="col-span-2">
          <TagEditor tags={issue.tags} onChange={(tags) => patch({ tags })} />
        </Row>
        {(featureOn('meeting') || featureOn('portal') || featureOn('outsidePortal')) && (
          <div className="col-span-2 grid gap-3 rounded-2xl bg-muted/60 p-3">
            {featureOn('meeting') && (
              <label className="flex items-center justify-between gap-3 text-sm font-medium">
                <span>
                  On the meeting agenda
                  <span className="block text-xs font-normal text-muted-foreground">Shows in the weekly meeting view</span>
                </span>
                <Switch checked={issue.meetingAgenda} onCheckedChange={(meetingAgenda) => patch({ meetingAgenda })} />
              </label>
            )}
            {(featureOn('portal') || featureOn('statusReports') || featureOn('outsidePortal')) && (
              <label className="flex items-center justify-between gap-3 text-sm font-medium">
                <span>
                  Client visible
                  <span className="block text-xs font-normal text-muted-foreground">
                    {featureOn('portal') ? 'The owner and GC can see this task' : 'Lists it under action items on the client status report'}
                  </span>
                </span>
                <Switch checked={issue.clientVisible} onCheckedChange={(clientVisible) => patch({ clientVisible })} />
              </label>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
