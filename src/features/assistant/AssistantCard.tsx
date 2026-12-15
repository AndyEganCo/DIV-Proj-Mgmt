import { useMutation, useQuery } from '@tanstack/react-query'
import { Copy, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  checkBomAgainstIr,
  draftChangeOrder,
  draftRfiFromIssue,
  getCurrentUserId,
  listRfiCandidates,
  rfiLink,
  saveRfiDraft,
  summarizeProject,
  type MismatchAction,
  type RfiDraft,
} from '@/data/api'
import { cn } from '@/lib/utils'
import { projectRefOf } from '@/lib/projectRef'

type View = 'summary' | 'bom' | 'co' | 'rfi' | null

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`

const ACTION_TONE: Record<MismatchAction, string> = {
  'Raise a CO': 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  'Check the design': 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  'Release extra gear': 'bg-muted text-muted-foreground',
}

const NOTE = 'Drafted from project data. Check it before you send or save anything.'

function SummaryView({ projectId }: { projectId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['assistant', 'summary', projectId], queryFn: () => summarizeProject(projectId) })
  if (isLoading || !data) return <Skeleton className="h-40 rounded-lg" />
  return (
    <div className="grid gap-4 text-sm">
      <p className="leading-relaxed">{data.paragraph}</p>
      <div>
        <div className="mb-1 text-xs font-semibold text-muted-foreground">Next steps</div>
        <ul className="list-disc space-y-1 pl-5">
          {data.nextSteps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
      <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Built from: {data.facts.join('. ')}.</div>
    </div>
  )
}

function BomView({ projectId, onDraftCo }: { projectId: string; onDraftCo: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['assistant', 'bom', projectId], queryFn: () => checkBomAgainstIr(projectId) })
  if (isLoading || !data) return <Skeleton className="h-40 rounded-lg" />
  return (
    <div className="grid gap-3 text-sm">
      <p>{data.headline}</p>
      {data.findings.length > 0 && (
        <ul className="max-h-[45dvh] divide-y overflow-y-auto rounded-lg border">
          {data.findings.map((f) => (
            <li key={f.partNumber} className="grid gap-1 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold">{f.partNumber}</span>
                <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', ACTION_TONE[f.action])}>{f.action}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">
                  BOM {f.bomQty} / IR {f.irQty}
                </span>
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {f.manufacturer} {f.description}
              </div>
              <div className="text-xs">{f.why}</div>
            </li>
          ))}
        </ul>
      )}
      {data.findings.some((f) => f.action === 'Raise a CO') && (
        <div>
          <Button variant="outline" size="sm" onClick={onDraftCo}>
            Draft the CO from this
          </Button>
        </div>
      )}
    </div>
  )
}

function CoView({ projectId }: { projectId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['assistant', 'co', projectId], queryFn: () => draftChangeOrder(projectId) })
  if (isLoading || !data) return <Skeleton className="h-40 rounded-lg" />
  return (
    <div className="grid gap-3 text-sm">
      <div className="font-display font-semibold text-div-navy dark:text-white">{data.title}</div>
      <p>{data.reason}</p>
      {data.lines.length > 0 && (
        <>
          <ul className="max-h-[40dvh] divide-y overflow-y-auto rounded-lg border">
            {data.lines.map((l) => (
              <li key={l.partNumber} className="flex items-baseline gap-2 px-3 py-2 text-xs">
                <span className="font-mono">{l.qty} x</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-mono font-semibold">{l.partNumber}</span> {l.description}
                </span>
                <span className="font-mono">{l.ext === null ? 'price TBD' : money(l.ext)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between font-semibold">
            <span>Total, equipment only</span>
            <span className="font-mono">{money(data.total)}</span>
          </div>
          {data.unpriced > 0 && <p className="text-xs text-muted-foreground">{data.unpriced} lines need a price from sales.</p>}
        </>
      )}
      <div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(data.text)
            toast.success('CO text copied')
          }}
        >
          <Copy /> Copy CO text
        </Button>
        {data.lines.length > 0 && (
          <Button asChild variant="ghost" size="sm" className="ml-2">
            <Link to={`/projects/${projectRefOf(projectId)}/change-orders`}>Open change orders</Link>
          </Button>
        )}
      </div>
    </div>
  )
}

function RfiEditor({ projectId, draft, onSaved }: { projectId: string; draft: RfiDraft; onSaved: () => void }) {
  const navigate = useNavigate()
  const [subject, setSubject] = useState(draft.subject)
  const [question, setQuestion] = useState(draft.question)
  const [proposal, setProposal] = useState(draft.proposal)
  const save = useMutation({
    mutationFn: () => saveRfiDraft(projectId, { ...draft, subject, question, proposal }, { kind: 'user', id: getCurrentUserId() ?? '' }),
  })
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          const rfi = await save.mutateAsync()
          toast.success('RFI saved as a draft', { action: { label: 'Open', onClick: () => navigate(rfiLink(rfi)) } })
          onSaved()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'The RFI was not saved')
        }
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="rfi-subject">Subject</Label>
        <Input id="rfi-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rfi-question">Question</Label>
        <Textarea id="rfi-question" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rfi-proposal">Our proposal</Label>
        <Textarea id="rfi-proposal" rows={2} value={proposal} onChange={(e) => setProposal(e.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground">To {draft.assignedToName}. Saved as a draft, nothing is sent yet.</p>
      <div>
        <Button type="submit" size="sm" disabled={save.isPending}>
          Save as RFI draft
        </Button>
      </div>
    </form>
  )
}

function RfiView({ projectId, onSaved }: { projectId: string; onSaved: () => void }) {
  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ['assistant', 'rfi-candidates', projectId],
    queryFn: () => listRfiCandidates(projectId),
  })
  const [picked, setPicked] = useState<string | null>(null)
  const issueId = picked ?? candidates[0]?.id ?? null
  const { data: draft } = useQuery({ queryKey: ['assistant', 'rfi', issueId], queryFn: () => draftRfiFromIssue(issueId!), enabled: !!issueId })
  if (isLoading) return <Skeleton className="h-40 rounded-lg" />
  if (!candidates.length) return <p className="text-sm text-muted-foreground">No open issues to turn into an RFI.</p>
  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-1.5">
        <Label htmlFor="rfi-issue">From issue</Label>
        <SearchSelect id="rfi-issue" value={issueId ?? ''} onChange={(e) => setPicked(e.target.value)}>
          {candidates.map((c) => (
            <SearchSelectOption key={c.id} value={c.id}>
              {c.label}
              {c.waiting ? ' (waiting on info)' : ''}
            </SearchSelectOption>
          ))}
        </SearchSelect>
      </div>
      {draft && draft.issueId === issueId ? (
        <RfiEditor key={draft.issueId} projectId={projectId} draft={draft} onSaved={onSaved} />
      ) : (
        <Skeleton className="h-40 rounded-lg" />
      )}
    </div>
  )
}

const TITLES: Record<Exclude<View, null>, { title: string; description: string }> = {
  summary: { title: 'Project summary', description: NOTE },
  bom: {
    title: 'BOM against IR',
    description: 'Every part on the current BOM compared with the D365 Items Required, with what to do about each gap.',
  },
  co: { title: 'Change order draft', description: NOTE },
  rfi: { title: 'RFI draft', description: NOTE },
}

/** Overview card with the assistant's actions. Everything it writes is a draft for a person to check. */
export function AssistantCard({ projectId }: { projectId: string }) {
  const [view, setView] = useState<View>(null)
  const actions: { key: Exclude<View, null>; label: string }[] = [
    { key: 'summary', label: 'Summarize this project' },
    { key: 'bom', label: 'Check BOM against IR' },
    { key: 'co', label: 'Draft a change order' },
    { key: 'rfi', label: 'Draft an RFI from an issue' },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-display text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
            <Sparkles className="size-4" />
          </span>
          Assistant
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => setView(a.key)}
            className="rounded-lg px-2 py-1.5 text-left text-sm font-medium text-div-blue-deep hover:bg-muted/60 dark:text-div-blue"
          >
            {a.label}
          </button>
        ))}
      </CardContent>
      <Dialog open={view !== null} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
          {view && (
            <>
              <DialogHeader>
                <DialogTitle className="font-display">{TITLES[view].title}</DialogTitle>
                <DialogDescription>{TITLES[view].description}</DialogDescription>
              </DialogHeader>
              {view === 'summary' && <SummaryView projectId={projectId} />}
              {view === 'bom' && <BomView projectId={projectId} onDraftCo={() => setView('co')} />}
              {view === 'co' && <CoView projectId={projectId} />}
              {view === 'rfi' && <RfiView projectId={projectId} onSaved={() => setView(null)} />}
              <DialogFooter>
                <Button variant="outline" onClick={() => setView(null)}>
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
