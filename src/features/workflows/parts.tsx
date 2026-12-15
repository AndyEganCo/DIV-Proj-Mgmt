import { Paperclip, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { SearchSelect, SearchSelectGroup, SearchSelectOption } from '@/components/SearchSelect'
import { MAX_INLINE_ATTACHMENT, type MessageView, type PartyInfo } from '@/data/api'
import type { PartyRef, RfiImpact, RfiStatus, SubmittalAction, SubmittalStatus, WorkflowMessage } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'

const pill = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'

const RFI_STATUS: Record<RfiStatus, string> = {
  Draft: 'bg-muted text-muted-foreground',
  Open: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Answered: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Closed: 'bg-muted text-foreground',
  Void: 'bg-muted text-muted-foreground line-through',
}

const SUBMITTAL_STATUS: Record<SubmittalStatus, string> = {
  Draft: 'bg-muted text-muted-foreground',
  Submitted: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Returned: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Closed: 'bg-muted text-foreground',
}

const ACTION: Record<SubmittalAction, string> = {
  Approved: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Approved as noted': 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  'Revise and resubmit': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Rejected: 'bg-div-red/15 text-div-red',
}

export const RfiStatusBadge = ({ status }: { status: RfiStatus }) => <span className={cn(pill, RFI_STATUS[status])}>{status}</span>
export const SubmittalStatusBadge = ({ status }: { status: SubmittalStatus }) => <span className={cn(pill, SUBMITTAL_STATUS[status])}>{status}</span>
export const ActionBadge = ({ action }: { action: SubmittalAction }) => <span className={cn(pill, ACTION[action])}>{action}</span>

export function OrderRiskBadge({ risk }: { risk: 'late' | 'soon' | null }) {
  if (!risk) return null
  return <span className={cn(pill, risk === 'late' ? 'bg-div-red/15 text-div-red' : 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange')}>{risk === 'late' ? 'Order date passed' : 'Order this week'}</span>
}

export function ImpactText({ label, value }: { label: string; value: RfiImpact }) {
  return (
    <span className={cn('text-xs', value === 'None' ? 'text-muted-foreground' : 'font-medium')}>
      {label}: {value === 'None' ? 'none' : value === 'TBD' ? 'to be determined' : 'yes'}
    </span>
  )
}

/** Who has to act next. Outside parties show their company so it reads like the log. Stacked puts the company on its own line, for tables. */
export function BallInCourt({ party, stacked, currentUserId }: { party: PartyInfo | null; stacked?: boolean; currentUserId?: string | null }) {
  if (!party) return <span className="text-xs text-muted-foreground">No one</span>
  const you = party.kind === 'user' && party.id === currentUserId
  const company = party.internal ? 'Diversified' : party.company
  const dot = <span className={cn('size-1.5 shrink-0 rounded-full', party.internal ? 'bg-div-blue' : 'bg-muted-foreground/60')} aria-hidden />
  if (stacked)
    return (
      <span className="flex min-w-0 items-baseline gap-1.5 text-sm">
        <span className="relative -top-px">{dot}</span>
        <span className="min-w-0">
          <span className={cn('block truncate', you && 'font-semibold')}>{you ? 'You' : party.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{company}</span>
        </span>
      </span>
    )
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm">
      {dot}
      <span className="min-w-0 truncate">
        <span className={cn(you && 'font-semibold')}>{you ? 'You' : party.name}</span>
        {company && <span className="text-muted-foreground">, {company}</span>}
      </span>
    </span>
  )
}

export const refKey = (p: PartyRef) => `${p.kind}:${p.id}`
export const parseRefKey = (k: string): PartyRef | null => {
  const [kind, id] = k.split(':')
  return kind === 'user' || kind === 'contact' ? { kind, id } : null
}

/** One person, from the project team or outside contacts. */
export function PartySelect({ id, value, onChange, parties, placeholder = 'Choose', className }: { id?: string; value: string; onChange: (key: string) => void; parties: PartyInfo[]; placeholder?: string; className?: string }) {
  const team = parties.filter((p) => p.internal)
  const outside = parties.filter((p) => !p.internal)
  return (
    <SearchSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn('h-9 w-full text-sm', className)}>
      <SearchSelectOption value="">{placeholder}</SearchSelectOption>
      <SearchSelectGroup label="Outside parties">
        {outside.map((p) => (
          <SearchSelectOption key={refKey(p)} value={refKey(p)}>
            {joinParts([p.name, p.company])}
          </SearchSelectOption>
        ))}
      </SearchSelectGroup>
      <SearchSelectGroup label="Project team">
        {team.map((p) => (
          <SearchSelectOption key={refKey(p)} value={refKey(p)}>
            {p.name}
          </SearchSelectOption>
        ))}
      </SearchSelectGroup>
    </SearchSelect>
  )
}

/** Copy list: add people one at a time, remove with the x. */
export function DistributionPicker({ value, onChange, parties }: { value: string[]; onChange: (keys: string[]) => void; parties: PartyInfo[] }) {
  const chosen = value.map((k) => parties.find((p) => refKey(p) === k)).filter((p): p is PartyInfo => !!p)
  return (
    <div className="grid gap-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Copied">
          {chosen.map((p) => (
            <li key={refKey(p)} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 py-0.5 pr-1 pl-2 text-xs">
              {p.name}
              <button type="button" aria-label={`Remove ${p.name}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => onChange(value.filter((k) => k !== refKey(p)))}>
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PartySelect value="" placeholder="Add someone to copy" parties={parties.filter((p) => !value.includes(refKey(p)))} onChange={(k) => k && onChange([...value, k])} />
    </div>
  )
}

type Attachments = WorkflowMessage['attachments']

/**
 * Pick files to attach. Small files are kept in the demo store; bigger ones
 * become a mock SharePoint link, which is where the real files will live.
 */
export function AttachmentPicker({ value, onChange, sharePointBase }: { value: Attachments; onChange: (a: Attachments) => void; sharePointBase: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setReading(true)
    const next = await Promise.all(
      [...files].map(
        (f) =>
          new Promise<Attachments[number]>((resolve) => {
            if (f.size > MAX_INLINE_ATTACHMENT) return resolve({ name: f.name, url: `${sharePointBase}/${encodeURIComponent(f.name)}` })
            const reader = new FileReader()
            reader.onload = () => resolve({ name: f.name, url: String(reader.result) })
            reader.onerror = () => resolve({ name: f.name, url: `${sharePointBase}/${encodeURIComponent(f.name)}` })
            reader.readAsDataURL(f)
          }),
      ),
    )
    setReading(false)
    onChange([...value, ...next])
    if (input.current) input.current.value = ''
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" multiple className="sr-only" aria-label="Attach files" onChange={(e) => add(e.target.files)} />
      <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={reading}>
        <Paperclip /> Attach files
      </Button>
      {value.map((a, i) => (
        <span key={`${a.name}-${i}`} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 py-0.5 pr-1 pl-2 text-xs">
          {a.name}
          <button type="button" aria-label={`Remove ${a.name}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  )
}

export function AttachmentLinks({ attachments }: { attachments: Attachments }) {
  if (!attachments.length) return null
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {attachments.map((a, i) => (
        <li key={`${a.name}-${i}`}>
          <a href={a.url} target="_blank" rel="noreferrer" download={a.url.startsWith('data:') ? a.name : undefined} className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs text-link hover:underline">
            <Paperclip className="size-3" /> {a.name}
          </a>
        </li>
      ))}
    </ul>
  )
}

const KIND_LABEL: Record<WorkflowMessage['kind'], string> = {
  question: 'Question',
  response: 'Response',
  answer: 'Official answer',
  submitted: 'Submitted',
  review: 'Review',
  note: 'Note',
}

/** The RFI or submittal conversation, oldest first. */
export function MessageThread({ messages, empty }: { messages: MessageView[]; empty: ReactNode }) {
  if (!messages.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ol className="grid gap-4">
      {messages.map((m) => (
        <li key={m.id} className="flex gap-3">
          <UserAvatar user={{ name: m.authorName, avatarColor: m.authorInternal ? 'var(--div-navy)' : 'var(--div-blue-deep)' }} className="mt-0.5 size-8 text-xs" />
          <div className={cn('min-w-0 flex-1 rounded-lg border px-3 py-2', m.kind === 'answer' && 'border-div-capri/50 bg-div-capri/5', m.kind === 'review' && 'bg-muted/40')}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-sm font-semibold">{m.authorName}</span>
              <span className="text-xs text-muted-foreground">{m.authorInternal ? 'Diversified' : m.authorCompany}</span>
              <span className="text-xs font-medium text-muted-foreground">
                {KIND_LABEL[m.kind]}
                {m.revision != null && ` · Rev ${m.revision}`}
              </span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{formatDate(m.createdAt.slice(0, 10), 'MMM d, yyyy')}</span>
            </div>
            {m.action && (
              <div className="mt-1">
                <ActionBadge action={m.action} />
              </div>
            )}
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap">{m.body}</p>
            <AttachmentLinks attachments={m.attachments} />
            {m.loggedByName && <p className="mt-1.5 text-[11px] text-muted-foreground">Received by email, logged by {m.loggedByName}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function StatTiles({ stats }: { stats: { label: string; value: ReactNode; tone?: 'danger' | 'warn' }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-xl border bg-card px-4 py-3">
          <dt className="text-xs text-muted-foreground">{s.label}</dt>
          <dd className={cn('font-display text-2xl font-bold', s.tone === 'danger' && 'text-div-red', s.tone === 'warn' && 'text-[#a35a00] dark:text-div-orange')}>{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Segmented control for view filters. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground hover:text-foreground', value === o.value && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue')}
        >
          {o.label}
          {o.count != null && <span className="ml-1.5 text-xs tabular-nums opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-2 py-1.5 text-sm">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

export function DueText({ date, daysPastDue }: { date: string | null; daysPastDue: number }) {
  if (!date) return <span className="text-muted-foreground">None</span>
  return (
    <span className={cn('tabular-nums', daysPastDue > 0 && 'font-semibold text-div-red')}>
      {formatDate(date, 'MMM d')}
      {daysPastDue > 0 && <span className="ml-1 text-xs">({daysPastDue}d late)</span>}
    </span>
  )
}

const FIELD: Record<string, string> = {
  dueDate: 'the due date',
  clientVisible: 'client report',
  costImpact: 'cost impact',
  scheduleImpact: 'schedule impact',
  ballInCourt: 'ball in court',
  specSection: 'spec section',
  drawingRef: 'drawing',
  requiredOnSite: 'required on site',
  leadTimeDays: 'lead time',
}
const VERB: Record<string, string> = {
  created: 'created it',
  sent: 'sent it',
  answered: 'logged the answer',
  followUp: 'asked a follow up',
  closed: 'closed it',
  voided: 'voided it',
  responded: 'added a response',
  submitted: 'submitted it for review',
  resubmitted: 'resubmitted it',
}

export function HistoryList({ entries }: { entries: { id: string; action: string; field?: string; oldValue?: string | null; newValue?: string | null; actorName: string; at: string }[] }) {
  // The status line that goes with a named step says nothing new
  const shown = entries.filter((e) => !(e.action === 'updated' && e.field === 'status'))
  const text = (e: (typeof entries)[number]) => {
    if (e.action === 'returned') return `logged the review: ${e.newValue}`
    if (e.field === 'changeOrder') return `requested change order ${e.newValue}`
    if (e.action === 'updated' && e.field) return `changed ${FIELD[e.field] ?? e.field}${e.oldValue ? ` from ${e.oldValue}` : ''} to ${e.newValue ?? 'blank'}`
    return VERB[e.action] ?? e.action
  }
  return (
    <ol className="grid gap-2 text-sm">
      {shown.map((e) => (
        <li key={e.id} className="flex flex-wrap gap-x-2">
          <span className="font-medium">{e.actorName}</span>
          <span className="text-muted-foreground">{text(e)}</span>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{formatDate(e.at.slice(0, 10), 'MMM d')}</span>
        </li>
      ))}
    </ol>
  )
}
