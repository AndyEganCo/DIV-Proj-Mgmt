import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Textarea } from '@/components/ui/textarea'
import { submittalNumber } from '@/data/api'
import { SUBMITTAL_TYPES, type SubmittalType, type WorkflowMessage } from '@/data/types'
import { useCreateSubmittal, useWorkflowFormOptions } from './hooks'
import { AttachmentPicker, DistributionPicker, parseRefKey, PartySelect } from './parts'
import { projectRefOf } from '@/lib/projectRef'

export function NewSubmittalDialog({ projectId, open, onOpenChange, sharePointBase = '' }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void; sharePointBase?: string }) {
  const navigate = useNavigate()
  const { data: options } = useWorkflowFormOptions(projectId, open)
  const create = useCreateSubmittal()
  const [title, setTitle] = useState('')
  const [type, setType] = useState<SubmittalType>('Product data')
  const [spec, setSpec] = useState('')
  const [reviewer, setReviewer] = useState('')
  const [cc, setCc] = useState<string[]>([])
  const [onSite, setOnSite] = useState('')
  const [lead, setLead] = useState('')
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<WorkflowMessage['attachments']>([])

  const submit = (send: boolean) => {
    const r = parseRefKey(reviewer)
    if (!r) return toast.error('Choose the reviewer.')
    if (send && !files.length) return toast.error('Attach the package before you submit it.')
    create.mutate(
      [
        {
          projectId,
          title,
          type,
          specSection: spec,
          reviewer: r,
          distribution: cc.map(parseRefKey).filter((p) => !!p),
          requiredOnSite: onSite || null,
          leadTimeDays: lead ? Number(lead) : null,
          note,
          attachments: files,
          submit: send,
        },
      ],
      {
        onSuccess: (s) => {
          toast.success(send ? `${submittalNumber(s.seq)} submitted for review` : `${submittalNumber(s.seq)} saved as a draft`)
          onOpenChange(false)
          setTitle('')
          setSpec('')
          setReviewer('')
          setCc([])
          setOnSite('')
          setLead('')
          setNote('')
          setFiles([])
          navigate(`/projects/${projectRefOf(projectId)}/submittals/${s.id}`)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New submittal</DialogTitle>
          <DialogDescription>The package is saved as a Submittal document in the project folder. Each resubmittal adds a revision.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            submit(true)
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="sub-title">Title</Label>
            <Input id="sub-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wireless microphone product data" required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sub-type">Type</Label>
              <SearchSelect id="sub-type" className="h-9 w-full text-sm" value={type} onChange={(e) => setType(e.target.value as SubmittalType)}>
                {SUBMITTAL_TYPES.map((t) => (
                  <SearchSelectOption key={t} value={t}>
                    {t}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sub-spec">Spec section</Label>
              <Input id="sub-spec" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="27 41 16" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sub-reviewer">Reviewer</Label>
              <PartySelect id="sub-reviewer" value={reviewer} onChange={setReviewer} parties={options?.parties ?? []} />
            </div>
            <div className="grid gap-1.5">
              <Label>Copy</Label>
              <DistributionPicker value={cc} onChange={setCc} parties={(options?.parties ?? []).filter((p) => `${p.kind}:${p.id}` !== reviewer)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sub-onsite">Required on site</Label>
              <Input id="sub-onsite" type="date" value={onSite} onChange={(e) => setOnSite(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sub-lead">Lead time in days</Label>
              <Input id="sub-lead" type="number" min={0} value={lead} onChange={(e) => setLead(e.target.value)} placeholder="35" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sub-note">Transmittal note</Label>
            <Textarea id="sub-note" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" placeholder="For review and approval." />
          </div>
          <AttachmentPicker value={files} onChange={setFiles} sharePointBase={`${sharePointBase}/Submittals`} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={() => submit(false)}>
              Save draft
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Submit for review
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
