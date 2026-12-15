import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Textarea } from '@/components/ui/textarea'
import { featureOn } from '@/app/features'
import { rfiNumber } from '@/data/api'
import type { RfiImpact, WorkflowMessage } from '@/data/types'
import { useCreateRfi, useWorkflowFormOptions } from './hooks'
import { AddContactInline } from './AddContactInline'
import { AttachmentPicker, DistributionPicker, parseRefKey, PartySelect } from './parts'
import { projectRefOf } from '@/lib/projectRef'

const IMPACTS: RfiImpact[] = ['None', 'TBD', 'Yes']
const selectClass = 'h-9 w-full text-sm'

export function NewRfiDialog({ projectId, open, onOpenChange, sharePointBase = '' }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void; sharePointBase?: string }) {
  const navigate = useNavigate()
  const { data: options } = useWorkflowFormOptions(projectId, open)
  const create = useCreateRfi()
  const [subject, setSubject] = useState('')
  const [question, setQuestion] = useState('')
  const [proposal, setProposal] = useState('')
  const [to, setTo] = useState('')
  const [cc, setCc] = useState<string[]>([])
  const [spec, setSpec] = useState('')
  const [drawing, setDrawing] = useState('')
  const [revisionId, setRevisionId] = useState('')
  const [issueId, setIssueId] = useState('')
  const [due, setDue] = useState('')
  const [cost, setCost] = useState<RfiImpact>('None')
  const [schedule, setSchedule] = useState<RfiImpact>('None')
  const [clientVisible, setClientVisible] = useState(false)
  const [files, setFiles] = useState<WorkflowMessage['attachments']>([])

  const reset = () => {
    setSubject('')
    setQuestion('')
    setProposal('')
    setTo('')
    setCc([])
    setSpec('')
    setDrawing('')
    setRevisionId('')
    setIssueId('')
    setDue('')
    setCost('None')
    setSchedule('None')
    setClientVisible(false)
    setFiles([])
  }

  const submit = (send: boolean) => {
    const assignedTo = parseRefKey(to)
    if (!assignedTo) return toast.error('Choose who must answer.')
    create.mutate(
      [
        {
          projectId,
          subject,
          question,
          proposal,
          specSection: spec,
          drawingRef: drawing,
          revisionId: revisionId || null,
          issueId: issueId || null,
          assignedTo,
          distribution: cc.map(parseRefKey).filter((p) => !!p),
          costImpact: cost,
          scheduleImpact: schedule,
          dueDate: due || null,
          clientVisible,
          attachments: files,
          send,
        },
      ],
      {
        onSuccess: (rfi) => {
          toast.success(send ? `${rfiNumber(rfi.seq)} sent` : `${rfiNumber(rfi.seq)} saved as a draft`)
          reset()
          onOpenChange(false)
          navigate(`/projects/${projectRefOf(projectId)}/rfis/${rfi.id}`)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New RFI</DialogTitle>
          <DialogDescription>
            {featureOn('outbox')
              ? 'Ask one clear question. Sending emails the person who must answer and everyone copied.'
              : 'Ask one clear question. Sending puts the ball in their court and tells the people copied at Diversified.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            submit(true)
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="rfi-subject">Subject</Label>
            <Input id="rfi-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Backing for the lobby display wall" required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rfi-question">Question</Label>
            <Textarea id="rfi-question" value={question} onChange={(e) => setQuestion(e.target.value)} className="min-h-24" required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rfi-proposal">Proposed answer</Label>
            <Textarea id="rfi-proposal" value={proposal} onChange={(e) => setProposal(e.target.value)} className="min-h-16" placeholder="What we suggest, so they can just confirm" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-to">To (must answer)</Label>
              <PartySelect id="rfi-to" value={to} onChange={setTo} parties={options?.parties ?? []} />
              <AddContactInline projectId={projectId} onAdded={(c) => setTo(`contact:${c.id}`)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Copy</Label>
              <DistributionPicker value={cc} onChange={setCc} parties={(options?.parties ?? []).filter((p) => `${p.kind}:${p.id}` !== to)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-spec">Spec section</Label>
              <Input id="rfi-spec" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="27 41 16" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-drawing">Sheet or detail</Label>
              <Input id="rfi-drawing" value={drawing} onChange={(e) => setDrawing(e.target.value)} placeholder="AV-501 detail 3" />
            </div>
            {!!options?.drawings.length && (
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-rev">Drawing revision</Label>
              <SearchSelect id="rfi-rev" className={selectClass} value={revisionId} onChange={(e) => setRevisionId(e.target.value)}>
                <SearchSelectOption value="">None</SearchSelectOption>
                {options?.drawings.map((d) => (
                  <SearchSelectOption key={d.revisionId} value={d.revisionId}>
                    {d.label}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-issue">From issue</Label>
              <SearchSelect id="rfi-issue" className={selectClass} value={issueId} onChange={(e) => setIssueId(e.target.value)}>
                <SearchSelectOption value="">None</SearchSelectOption>
                {options?.issues.map((i) => (
                  <SearchSelectOption key={i.id} value={i.id}>
                    {i.label}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rfi-due">Answer needed by</Label>
              <Input id="rfi-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              <span className="text-xs text-muted-foreground">Blank means 7 days after sending.</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="rfi-cost">Cost impact</Label>
                <SearchSelect id="rfi-cost" className={selectClass} value={cost} onChange={(e) => setCost(e.target.value as RfiImpact)}>
                  {IMPACTS.map((i) => (
                    <SearchSelectOption key={i} value={i}>
                      {i}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rfi-schedule">Schedule impact</Label>
                <SearchSelect id="rfi-schedule" className={selectClass} value={schedule} onChange={(e) => setSchedule(e.target.value as RfiImpact)}>
                  {IMPACTS.map((i) => (
                    <SearchSelectOption key={i} value={i}>
                      {i}
                    </SearchSelectOption>
                  ))}
                </SearchSelect>
              </div>
            </div>
          </div>
          {featureOn('rfiFiles') && <AttachmentPicker value={files} onChange={setFiles} sharePointBase={`${sharePointBase}/RFIs`} />}
          {(featureOn('statusReports') || featureOn('portal')) && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={clientVisible} onCheckedChange={(v) => setClientVisible(v === true)} />
              Show on the client status report
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={() => submit(false)}>
              Save draft
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Send RFI
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
