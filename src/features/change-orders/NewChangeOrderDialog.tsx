import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Textarea } from '@/components/ui/textarea'
import { CHANGE_ORDER_REASONS, CHANGE_ORDER_SOURCE_LABEL, createChangeOrder, issueNumber, rfiNumber } from '@/data/api'
import type { ChangeOrderReason, ChangeOrderSourceKind } from '@/data/types'
import { useCoAction, useProjectIssues, useProjectRfis } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

const SOURCES = Object.keys(CHANGE_ORDER_SOURCE_LABEL) as ChangeOrderSourceKind[]

/** Request a change order. Anyone on the team can, including from the field. Pricing comes next. */
export function NewChangeOrderDialog({
  projectId,
  issueId,
  rfiId,
  open,
  onOpenChange,
}: {
  projectId: string
  issueId?: string | null
  /** Started from an RFI with cost impact */
  rfiId?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const { data: issues = [] } = useProjectIssues(open ? projectId : undefined)
  const [title, setTitle] = useState('')
  const [scope, setScope] = useState('')
  const [reason, setReason] = useState<ChangeOrderReason>('Owner request')
  const { data: rfis = [] } = useProjectRfis(open ? projectId : undefined)
  const [kind, setKind] = useState<ChangeOrderSourceKind>(issueId ? 'issue' : rfiId ? 'rfi' : 'client')
  const [picked, setPicked] = useState<string>(issueId ?? '')
  const [pickedRfi, setPickedRfi] = useState<string>(rfiId ?? '')
  const [ref, setRef] = useState('')
  const create = useCoAction(createChangeOrder, (co) => `${co.number} requested`)

  const issue = issues.find((i) => i.id === picked)
  const rfi = rfis.find((r) => r.id === pickedRfi)
  const suggested = kind === 'issue' ? issue?.title : kind === 'rfi' ? rfi?.subject : undefined

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    create.mutate(
      [
        {
          projectId,
          title: title.trim() || suggested || '',
          scope,
          reason,
          source:
            kind === 'issue'
              ? { kind, issueId: picked || null, ref: issue ? issueNumber(issue.seq) : null }
              : kind === 'rfi' && rfi
                ? { kind, rfiId: rfi.id, ref: rfiNumber(rfi.seq) }
                : { kind, ref: ref.trim() || null },
        },
      ],
      {
        onSuccess: (co) => {
          onOpenChange(false)
          navigate(`/projects/${projectRefOf(projectId)}/change-orders/${co.id}`)
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="font-display">New change order</DialogTitle>
            <DialogDescription>Log the request now. Scope, pricing and approval come next.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="co-title">Title</Label>
            <Input
              id="co-title"
              value={title}
              placeholder={suggested ?? 'Add confidence monitor at pulpit'}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="co-source">Requested from</Label>
              <SearchSelect id="co-source" className="w-full" value={kind} onChange={(e) => setKind(e.target.value as ChangeOrderSourceKind)}>
                {SOURCES.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {CHANGE_ORDER_SOURCE_LABEL[s]}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="co-reason">Reason</Label>
              <SearchSelect id="co-reason" className="w-full" value={reason} onChange={(e) => setReason(e.target.value as ChangeOrderReason)}>
                {CHANGE_ORDER_REASONS.map((r) => (
                  <SearchSelectOption key={r} value={r}>
                    {r}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          </div>
          {kind === 'issue' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="co-issue">Issue</Label>
              <SearchSelect id="co-issue" className="w-full" value={picked} onChange={(e) => setPicked(e.target.value)}>
                <SearchSelectOption value="">Pick an issue</SearchSelectOption>
                {issues.map((i) => (
                  <SearchSelectOption key={i.id} value={i.id}>
                    {issueNumber(i.seq)} {i.title}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          ) : kind === 'rfi' && rfis.length > 0 ? (
            <div className="grid gap-1.5">
              <Label htmlFor="co-rfi">RFI</Label>
              <SearchSelect id="co-rfi" className="w-full" value={pickedRfi} onChange={(e) => setPickedRfi(e.target.value)}>
                <SearchSelectOption value="">Pick an RFI</SearchSelectOption>
                {rfis.map((r) => (
                  <SearchSelectOption key={r.id} value={r.id}>
                    {rfiNumber(r.seq)} {r.subject}
                    {r.costImpact === 'Yes' ? ', cost impact' : ''}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor="co-ref">{kind === 'rfi' ? 'RFI number' : 'Reference'}</Label>
              <Input
                id="co-ref"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                placeholder={kind === 'rfi' ? 'RFI-12' : 'Owner meeting, site walk'}
              />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="co-scope">Scope of work</Label>
            <Textarea
              id="co-scope"
              rows={3}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="What changes, where, and what is included. The client sees this."
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || !(title.trim() || suggested)}>
              Request change order
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
