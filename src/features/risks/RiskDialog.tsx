import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { IMPACT_LABEL, LIKELIHOOD_LABEL, riskLevel, type RiskInput, type RiskRow } from '@/data/api'
import { RISK_CATEGORIES, RISK_STATUSES, type Id, type RiskCategory, type RiskStatus } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { useCreateRisk, useProjectTeam, useRiskHistory, useUpdateRisk } from './hooks'
import { RiskLevelBadge } from './parts'

const EMPTY: RiskInput = {
  title: '',
  description: '',
  category: 'Schedule',
  likelihood: 3,
  impact: 3,
  ownerId: '',
  mitigation: '',
  status: 'Open',
  dueDate: null,
}

const FIELD_LABEL: Record<string, string> = {
  title: 'Title',
  category: 'Category',
  likelihood: 'Likelihood',
  impact: 'Impact',
  ownerId: 'Owner',
  mitigation: 'Mitigation',
  status: 'Status',
  dueDate: 'Mitigation due',
}

/** Add a risk, or edit one. Edits are audited field by field. */
export function RiskDialog({
  projectId,
  risk,
  open,
  onOpenChange,
  defaultOwnerId,
}: {
  projectId: Id
  risk: RiskRow | null
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultOwnerId: Id
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        {open && (
          <RiskForm key={risk?.id ?? 'new'} projectId={projectId} risk={risk} onDone={() => onOpenChange(false)} defaultOwnerId={defaultOwnerId} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RiskForm({ projectId, risk, onDone, defaultOwnerId }: { projectId: Id; risk: RiskRow | null; onDone: () => void; defaultOwnerId: Id }) {
  const { data: team = [] } = useProjectTeam(projectId)
  const { data: history = [] } = useRiskHistory(risk?.id ?? null)
  const create = useCreateRisk()
  const update = useUpdateRisk()
  const [form, setForm] = useState<RiskInput>(() =>
    risk
      ? {
          title: risk.title,
          description: risk.description,
          category: risk.category,
          likelihood: risk.likelihood,
          impact: risk.impact,
          ownerId: risk.ownerId,
          mitigation: risk.mitigation,
          status: risk.status,
          dueDate: risk.dueDate,
        }
      : { ...EMPTY, ownerId: defaultOwnerId },
  )

  const set = <K extends keyof RiskInput>(k: K, v: RiskInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const score = form.likelihood * form.impact
  const people = team.filter((m) => m.role !== 'viewer')
  const userName = (id: string | null | undefined) => team.find((m) => m.userId === id)?.user.name ?? id ?? ''

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) return
    if (risk) {
      await update.mutateAsync({ id: risk.id, patch: form })
      toast.success(`${risk.code} saved`)
    } else {
      const r = await create.mutateAsync({ projectId, input: form })
      toast.success(`Risk R-${String(r.seq).padStart(2, '0')} added`)
    }
    onDone()
  }

  const changes = history.filter((h) => h.action === 'updated')

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="font-display">{risk ? `${risk.code} ${risk.title}` : 'Add a risk'}</DialogTitle>
        <DialogDescription>
          Score is likelihood times impact. 15 and up is high and counts against project health until it is closed.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-1.5">
        <Label htmlFor="risk-title">Title</Label>
        <Input id="risk-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="What could go wrong" required />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="risk-desc">Detail</Label>
        <Textarea id="risk-desc" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="risk-likelihood">Likelihood</Label>
          <NativeSelect id="risk-likelihood" className="w-full" value={form.likelihood} onChange={(e) => set('likelihood', Number(e.target.value))}>
            {[1, 2, 3, 4, 5].map((n) => (
              <NativeSelectOption key={n} value={n}>
                {n} {LIKELIHOOD_LABEL[n]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="risk-impact">Impact</Label>
          <NativeSelect id="risk-impact" className="w-full" value={form.impact} onChange={(e) => set('impact', Number(e.target.value))}>
            {[1, 2, 3, 4, 5].map((n) => (
              <NativeSelectOption key={n} value={n}>
                {n} {IMPACT_LABEL[n]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        Score <RiskLevelBadge level={riskLevel(score)} score={score} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="risk-category">Category</Label>
          <NativeSelect id="risk-category" className="w-full" value={form.category} onChange={(e) => set('category', e.target.value as RiskCategory)}>
            {RISK_CATEGORIES.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {c}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="risk-status">Status</Label>
          <NativeSelect id="risk-status" className="w-full" value={form.status} onChange={(e) => set('status', e.target.value as RiskStatus)}>
            {RISK_STATUSES.map((s) => (
              <NativeSelectOption key={s} value={s}>
                {s}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="risk-owner">Owner</Label>
          <NativeSelect id="risk-owner" className="w-full" value={form.ownerId} onChange={(e) => set('ownerId', e.target.value)}>
            {people.map((m) => (
              <NativeSelectOption key={m.userId} value={m.userId}>
                {m.user.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="risk-due">Mitigation due</Label>
          <Input id="risk-due" type="date" value={form.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value || null)} />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="risk-mitigation">Mitigation</Label>
        <Textarea
          id="risk-mitigation"
          rows={3}
          value={form.mitigation}
          onChange={(e) => set('mitigation', e.target.value)}
          placeholder="What we are doing about it, and who"
        />
      </div>

      {risk && changes.length > 0 && (
        <div className="grid gap-1 rounded-lg border p-3 text-xs">
          <div className="font-semibold">History</div>
          {changes.slice(0, 6).map((h) => {
            const fmt = (v: string | null | undefined) => (h.field === 'ownerId' ? userName(v) : h.field === 'dueDate' ? formatDate(v) : v || 'none')
            return (
              <div key={h.id} className="text-muted-foreground">
                {h.actorName} changed {FIELD_LABEL[h.field ?? ''] ?? h.field} from {fmt(h.oldValue)} to {fmt(h.newValue)},{' '}
                {formatDate(h.at.slice(0, 10), 'MMM d')}
              </div>
            )
          })}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!form.title.trim() || create.isPending || update.isPending}>
          {risk ? 'Save risk' : 'Add risk'}
        </Button>
      </DialogFooter>
    </form>
  )
}
