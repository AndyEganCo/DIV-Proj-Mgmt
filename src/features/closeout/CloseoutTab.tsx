import { CheckCircle2, Circle, CircleAlert, ExternalLink, FileCheck2, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { PriorityBadge } from '@/components/StatusBadge'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import type { CloseoutSignTarget, CloseoutStep, CloseoutView } from '@/data/api'
import type { CloseoutPackageStatus, IssuePriority } from '@/data/types'
import { useProjectTeam } from '@/features/risks/hooks'
import { formatDate, todayISO } from '@/lib/dates'
import { cn, joinParts } from '@/lib/utils'
import {
  useAddTraining,
  useCloseOut,
  useCloseout,
  useFileItem,
  useHandOff,
  useRecordSignature,
  useRequestSignoff,
  useSendItem,
  useSetPackageOwner,
  useSetTask,
} from './hooks'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

const pill = 'rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap'
const DONE = 'bg-div-capri/15 text-[#00776f] dark:text-div-capri'
const WAIT = 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange'
const PACKAGE_TONE: Record<CloseoutPackageStatus, string> = {
  'Not started': 'bg-muted text-muted-foreground',
  'In progress': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Filed: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  Sent: DONE,
}
const day = (iso: string | null | undefined, pattern = 'MMM d') => formatDate(iso?.slice(0, 10), pattern)

function StepIcon({ state }: { state: CloseoutStep['state'] }) {
  if (state === 'done') return <CheckCircle2 className="size-4 shrink-0 text-div-capri" aria-label="Done" />
  if (state === 'blocked') return <CircleAlert className="size-4 shrink-0 text-div-red" aria-label="Blocked" />
  return <Circle className="size-4 shrink-0 text-muted-foreground/60" aria-label="Open" />
}

// ---------- Signatures ----------

type SignMode = { target: CloseoutSignTarget; what: string; mode: 'request' | 'record' }

function SignDialog({ view, sign, onClose }: { view: CloseoutView; sign: SignMode | null; onClose: () => void }) {
  const request = useRequestSignoff()
  const record = useRecordSignature()
  const [fromId, setFromId] = useState('')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const projectId = view.project.id
  const final = sign?.target.kind === 'final'
  const close = () => {
    setFromId('')
    setName('')
    setNote('')
    onClose()
  }
  return (
    <Dialog open={!!sign} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {sign && (
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (sign.mode === 'request') {
                const who = fromId || view.signers[0]?.id
                if (!who) return
                await request.mutateAsync({ projectId, target: sign.target, fromId: who })
                toast.success('Sign off requested', { description: 'They get an email and see it in their portal.' })
              } else {
                await record.mutateAsync({ projectId, target: sign.target, name, note })
                toast.success(final ? 'Final acceptance recorded. Warranty starts today.' : 'Training signature recorded')
              }
              close()
            }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">{sign.mode === 'request' ? `Ask the owner to sign ${sign.what}` : `Record ${sign.what}`}</DialogTitle>
              <DialogDescription>
                {sign.mode === 'request'
                  ? 'They get an email with a link and sign in the project portal by typing their name.'
                  : 'For a signature taken on site, on the paper sign in sheet or your tablet. The scan files to 4340.'}
              </DialogDescription>
            </DialogHeader>
            {final && view.punch.open > 0 && (
              <p className="rounded-lg border border-div-orange/40 bg-div-orange/10 px-3 py-2 text-sm">
                {view.punch.open} open punch {view.punch.open === 1 ? 'item goes' : 'items go'} on the certificate as exceptions we still owe.
              </p>
            )}
            {sign.mode === 'request' ? (
              <div className="grid gap-1.5">
                <Label htmlFor="co-signer">Who signs for the owner</Label>
                <SearchSelect id="co-signer" value={fromId || view.signers[0]?.id || ''} onChange={(e) => setFromId(e.target.value)}>
                  {view.signers.map((s) => (
                    <SearchSelectOption key={s.id} value={s.id}>
                      {joinParts([s.name, s.detail])}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </div>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="co-name">Signed by</Label>
                  <Input id="co-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name as signed" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="co-note">Note</Label>
                  <Textarea id="co-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" rows={2} />
                </div>
              </>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={request.isPending || record.isPending || (sign.mode === 'record' && !name.trim())}>
                {sign.mode === 'request' ? 'Send request' : 'Record signature'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SignatureLine({ sig, onAsk, onRecord }: { sig: CloseoutView['finalAcceptance']; onAsk: () => void; onRecord: () => void }) {
  if (sig.signedAt)
    return (
      <div className="text-xs text-muted-foreground">
        <span className={cn(pill, DONE)}>Signed</span> {sig.signedName}, {day(sig.signedAt)}
        {sig.recordedByName ? ` on site, recorded by ${sig.recordedByName}` : ' in the portal'}
      </div>
    )
  return (
    <div className="flex flex-wrap items-center gap-2">
      {sig.requestedAt ? (
        <span className={cn(pill, WAIT)}>Waiting on {sig.requestedFromName ?? 'the owner'} since {day(sig.requestedAt)}</span>
      ) : (
        <Button size="sm" variant="outline" onClick={onAsk}>
          Ask to sign
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onRecord}>
        Record on site
      </Button>
    </div>
  )
}

// ---------- Cards ----------

function ChecklistCard({ view }: { view: CloseoutView }) {
  const setTask = useSetTask()
  const locked = !!view.closeout.closedAt
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="text-sm font-semibold">
          Closeout checklist{' '}
          <span className="font-normal text-muted-foreground">
            {view.done} of {view.steps.length}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">Most steps update from the project</span>
      </div>
      <ul className="divide-y">
        {view.steps.map((s) => (
          <li key={s.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            {s.source === 'manual' ? (
              <Checkbox
                id={`co-${s.key}`}
                checked={s.state === 'done'}
                disabled={locked}
                onCheckedChange={(v) => setTask.mutate({ projectId: view.project.id, key: s.key.replace('task:', ''), done: v === true })}
              />
            ) : (
              <StepIcon state={s.state} />
            )}
            <div className="min-w-0 flex-1">
              <label htmlFor={s.source === 'manual' ? `co-${s.key}` : undefined} className={cn(s.state === 'done' && 'text-muted-foreground')}>
                {s.label}
              </label>
              {s.detail && <div className={cn('text-xs text-muted-foreground', s.state === 'blocked' && 'text-div-red')}>{s.detail}</div>}
            </div>
            {s.link && (
              <Link to={`../${s.link}`} relative="path" className="shrink-0 text-xs font-medium text-link hover:underline">
                Open
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function FinalAcceptanceCard({ view, onSign }: { view: CloseoutView; onSign: (s: SignMode) => void }) {
  const f = view.finalAcceptance
  const target: CloseoutSignTarget = { kind: 'final' }
  const exceptions = view.closeout.exceptionIssueIds.length
  return (
    <Card className="gap-3 p-4">
      <div>
        <div className="text-xs font-semibold text-muted-foreground">Punch list to final acceptance</div>
        <div className="font-display text-lg font-bold text-div-navy dark:text-white">
          {f.signedAt ? 'Owner accepted the system' : view.punch.open ? `${view.punch.open} punch items open` : 'Punch list closed'}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ['Open', view.punch.open],
          ['High', view.punch.openHigh],
          ['Closed', view.punch.total - view.punch.open],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg border p-2">
            <div className={cn('font-display text-xl font-bold', label === 'High' && Number(n) > 0 && 'text-div-red')}>{n}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
      {view.punch.openHigh > 0 && !f.signedAt && (
        <ul className="grid gap-1.5">
          {view.punch.openItems
            .filter((i) => i.priority === 'High' || i.priority === 'Critical')
            .map((i) => (
              <li key={i.id} className="flex items-start gap-2 text-sm">
                <PriorityBadge priority={i.priority as IssuePriority} />
                <Link to={`../issues/${i.id}`} relative="path" className="min-w-0 flex-1 hover:underline">
                  <span className="font-mono text-xs text-muted-foreground">{i.number}</span> {i.title}
                </Link>
              </li>
            ))}
          <li className="text-xs text-div-red">High priority punch blocks final acceptance.</li>
        </ul>
      )}
      {f.signedAt && exceptions > 0 && (
        <p className="text-xs text-muted-foreground">
          {exceptions} punch {exceptions === 1 ? 'item was' : 'items were'} open at acceptance and listed as exceptions.
        </p>
      )}
      {view.canRequestFinal || f.signedAt || f.requestedAt ? (
        <SignatureLine
          sig={f}
          onAsk={() => onSign({ target, what: 'final acceptance', mode: 'request' })}
          onRecord={() => onSign({ target, what: 'final acceptance', mode: 'record' })}
        />
      ) : null}
      <Link to="../punch" relative="path" className="text-xs font-medium text-link hover:underline">
        Open the punch list
      </Link>
    </Card>
  )
}

function SendDialog({ view, itemKey, onClose }: { view: CloseoutView; itemKey: string | null; onClose: () => void }) {
  const send = useSendItem()
  const [picked, setPicked] = useState<string[]>([])
  const item = view.package.find((p) => p.key === itemKey)
  const close = () => {
    setPicked([])
    onClose()
  }
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {item && (
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              await send.mutateAsync({ projectId: view.project.id, key: item.key, toIds: picked })
              toast.success(`${item.label} sent`, { description: 'Emailed with the SharePoint link and shown in their portal.' })
              close()
            }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">Send {item.label}</DialogTitle>
              <DialogDescription>{item.fileName}</DialogDescription>
            </DialogHeader>
            <ul className="grid gap-2">
              {view.signers.map((s) => (
                <li key={s.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={`send-${s.id}`}
                    checked={picked.includes(s.id)}
                    onCheckedChange={(v) => setPicked((p) => (v === true ? [...p, s.id] : p.filter((x) => x !== s.id)))}
                  />
                  <label htmlFor={`send-${s.id}`}>
                    {s.name} <span className="text-muted-foreground">{s.detail}</span>
                  </label>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!picked.length || send.isPending}>
                Send
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function PackageCard({ view }: { view: CloseoutView }) {
  const file = useFileItem()
  const setOwner = useSetPackageOwner()
  const { data: team = [] } = useProjectTeam(view.project.id)
  const [sending, setSending] = useState<string | null>(null)
  const locked = !!view.closeout.closedAt
  const staff = team.filter((m) => m.role !== 'client' && m.role !== 'viewer')
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="text-sm font-semibold">Closeout package</div>
        <a href={view.closeoutFolderUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline">
          4300 Final docs <ExternalLink className="size-3" />
        </a>
      </div>
      <ul className="divide-y">
        {view.package.map((p) => (
          <li key={p.key} className="grid gap-2 px-4 py-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{p.label}</div>
                <a href={p.folderUrl} target="_blank" rel="noreferrer" className="block truncate text-xs text-muted-foreground hover:underline">
                  {p.folderPath.split('/').pop()}
                </a>
              </div>
              <span className={cn(pill, PACKAGE_TONE[p.status])}>{p.status === 'Sent' ? `Sent ${day(p.sentAt)}` : p.status}</span>
            </div>
            {p.fileName && <div className="truncate font-mono text-xs text-muted-foreground">{p.fileName}</div>}
            {!locked && (
              <div className="flex flex-wrap items-center gap-2">
                <SearchSelect
                  size="sm"
                  aria-label={`${p.label} owner`}
                  value={p.ownerId ?? ''}
                  onChange={(e) => setOwner.mutate({ projectId: view.project.id, key: p.key, userId: e.target.value || null })}
                >
                  <SearchSelectOption value="">No owner</SearchSelectOption>
                  {staff.map((m) => (
                    <SearchSelectOption key={m.userId} value={m.userId}>
                      {m.user.name}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
                {(p.status === 'Not started' || p.status === 'In progress') && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await file.mutateAsync({ projectId: view.project.id, key: p.key })
                      toast.success(`Filed to ${p.folderPath.split('/').pop()}`, {
                        description: p.key === 'asbuilt' ? 'As Built revision issued on the drawing set too.' : undefined,
                      })
                    }}
                  >
                    File to SharePoint
                  </Button>
                )}
                {p.status === 'Filed' && (
                  <Button size="sm" variant="outline" onClick={() => setSending(p.key)}>
                    Send to owner
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <SendDialog view={view} itemKey={sending} onClose={() => setSending(null)} />
    </Card>
  )
}

function TrainingDialog({ view, open, onOpenChange }: { view: CloseoutView; open: boolean; onOpenChange: (o: boolean) => void }) {
  const add = useAddTraining()
  const { data: team = [] } = useProjectTeam(view.project.id)
  const staff = team.filter((m) => m.role !== 'client' && m.role !== 'viewer')
  const [title, setTitle] = useState('')
  const [system, setSystem] = useState('')
  const [date, setDate] = useState(todayISO())
  const [hours, setHours] = useState('2')
  const [trainerId, setTrainerId] = useState('')
  const [attendees, setAttendees] = useState('')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            await add.mutateAsync({
              projectId: view.project.id,
              input: { title, system: system || 'General', date, hours: Number(hours) || 1, trainerId: trainerId || staff[0]?.userId || view.project.pmId, attendees: attendees.split(',') },
            })
            toast.success('Training session added')
            setTitle('')
            setAttendees('')
            onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Add a training session</DialogTitle>
            <DialogDescription>The owner signs the sign in sheet after the session.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="trn-title">Session</Label>
            <Input id="trn-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lighting console and DMX network" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="trn-system">System</Label>
              <Input id="trn-system" value={system} onChange={(e) => setSystem(e.target.value)} placeholder="Lighting Control" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="trn-trainer">Trainer</Label>
              <SearchSelect id="trn-trainer" value={trainerId || staff[0]?.userId || ''} onChange={(e) => setTrainerId(e.target.value)}>
                {staff.map((m) => (
                  <SearchSelectOption key={m.userId} value={m.userId}>
                    {m.user.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="trn-date">Date</Label>
              <Input id="trn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="trn-hours">Hours</Label>
              <Input id="trn-hours" type="number" min="0.5" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="trn-who">Attendees</Label>
            <Input id="trn-who" value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="Comma separated" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || add.isPending}>
              Add session
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TrainingCard({ view, onSign }: { view: CloseoutView; onSign: (s: SignMode) => void }) {
  const [adding, setAdding] = useState(false)
  const locked = !!view.closeout.closedAt
  const today = todayISO()
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="text-sm font-semibold">
          Owner training{' '}
          <span className="font-normal text-muted-foreground">
            {view.training.filter((t) => t.signature.signedAt).length} of {view.training.length} signed
          </span>
        </div>
        {!locked && (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus /> Add session
          </Button>
        )}
      </div>
      {view.training.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">No training sessions yet. Add one for each system the owner runs.</p>
      ) : (
        <ul className="divide-y">
          {view.training.map((t) => {
            const target: CloseoutSignTarget = { kind: 'training', sessionId: t.id }
            const what = 'the training sign in'
            return (
              <li key={t.id} className="flex items-start gap-3 px-4 py-3">
                <div className="w-14 shrink-0 pt-0.5 text-xs text-muted-foreground">
                  <div className="font-semibold text-foreground">{day(t.date)}</div>
                  {t.hours} h
                </div>
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div>
                    <div className="text-sm font-semibold">{t.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {t.system} · {t.attendees.join(', ')}
                    </div>
                  </div>
                  {t.date > today && !t.signature.signedAt ? (
                    <span className={cn(pill, 'w-fit bg-muted text-muted-foreground')}>Scheduled</span>
                  ) : locked && !t.signature.signedAt ? null : (
                    <SignatureLine
                      sig={{ ...t.signature, requestedFromName: t.requestedFromName, recordedByName: t.recordedByName }}
                      onAsk={() => onSign({ target, what, mode: 'request' })}
                      onRecord={() => onSign({ target, what, mode: 'record' })}
                    />
                  )}
                </div>
                <UserAvatar user={t.trainer} className="size-7 text-[10px]" />
              </li>
            )
          })}
        </ul>
      )}
      <TrainingDialog view={view} open={adding} onOpenChange={setAdding} />
    </Card>
  )
}

function ServiceCard({ view }: { view: CloseoutView }) {
  const s = view.service
  return (
    <Card className="gap-2 p-4">
      <div className="text-xs font-semibold text-muted-foreground">Warranty and service</div>
      <div className="font-display text-lg font-bold text-div-navy dark:text-white">
        {s.accepted ? `Service accepted ${day(s.acceptedAt)}` : view.finalAcceptance.signedAt ? 'Ready to hand off' : 'After final acceptance'}
      </div>
      <p className="text-sm text-muted-foreground">
        {s.handoffDone} of {s.handoffTotal} handoff items done
        {s.serviceLeadName ? `, service lead ${s.serviceLeadName}` : ''}. {s.warranties ? `${s.warranties} warranties recorded.` : 'Warranties start at final acceptance.'}
      </p>
      <Link to="../service" relative="path" className="text-xs font-medium text-link hover:underline">
        Open Warranty and service
      </Link>
    </Card>
  )
}

function MainAction({ view }: { view: CloseoutView }) {
  const handOff = useHandOff()
  const close = useCloseOut()
  const id = view.project.id
  if (view.closeout.closedAt) return null
  if (view.canClose)
    return (
      <Button
        disabled={close.isPending}
        onClick={async () => {
          await close.mutateAsync(id)
          toast.success('Project closed out', { description: 'Certificate of completion filed in 4340.' })
        }}
      >
        <FileCheck2 /> Close out project
      </Button>
    )
  if (view.finalAcceptance.signedAt && !view.service.accepted)
    return (
      <Button
        disabled={handOff.isPending}
        onClick={async () => {
          const { ticked } = await handOff.mutateAsync(id)
          toast.success('Handed off to service', { description: `${ticked} handoff items ticked from closeout. Service accepts on their tab.` })
        }}
      >
        Hand off to service
      </Button>
    )
  return null
}

/** /projects/:projectId/closeout: punch to final acceptance, closeout package, training sign off, checklist and handoff to service */
export function CloseoutTab() {
  const projectId = useProjectId() ?? ''
  const { data: view, isLoading } = useCloseout(projectId)
  const [sign, setSign] = useState<SignMode | null>(null)
  if (isLoading || !view) return <Skeleton className="h-96 rounded-xl" />
  const c = view.closeout
  const d = view.daysToCompletion
  return (
    <div className="grid gap-4">
      <Card className="gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-muted-foreground">Closeout</div>
            <div className="font-display text-2xl font-bold text-div-navy dark:text-white">
              {c.closedAt ? `Closed out ${day(c.closedAt, 'MMM d, yyyy')}` : `${view.percent}% complete`}
            </div>
            <div className="text-sm text-muted-foreground">
              {view.done} of {view.steps.length} steps · substantial completion {formatDate(view.project.substantialCompletion)}
              {!c.closedAt && (d > 0 ? `, ${d} days out` : d === 0 ? ', today' : `, ${-d} days ago`)}
            </div>
          </div>
          <MainAction view={view} />
        </div>
        <Progress value={view.percent} aria-label="Closeout progress" />
        {c.certificateFileName && (
          <a
            href={view.closeoutFolderUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline"
          >
            <FileCheck2 className="size-4" /> {c.certificateFileName}
          </a>
        )}
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="grid min-w-0 gap-4">
          <ChecklistCard view={view} />
          <TrainingCard view={view} onSign={setSign} />
        </div>
        <div className="grid min-w-0 gap-4">
          <FinalAcceptanceCard view={view} onSign={setSign} />
          <PackageCard view={view} />
          <ServiceCard view={view} />
        </div>
      </div>
      <SignDialog view={view} sign={sign} onClose={() => setSign(null)} />
    </div>
  )
}
