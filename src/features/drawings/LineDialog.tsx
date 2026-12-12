import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { DRAWING_PHASE_LABEL, type DrawingLineInput } from '@/data/api'
import { DRAWING_PHASES, type DesignCategory, type DesignListKind, type DrawingPhase } from '@/data/types'

export interface LineDraft {
  text: string
  hint: string
  categoryId: string
  phase: DrawingPhase | null
}

/** Add or edit one checklist line or prompt: text, hint, category and phase. */
export function LineDialog({
  open,
  onOpenChange,
  kind,
  categories,
  initial,
  title,
  description,
  saveLabel,
  onSave,
  pending,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: DesignListKind
  categories: DesignCategory[]
  initial: LineDraft
  title: string
  description?: string
  saveLabel: string
  onSave: (input: Omit<DrawingLineInput, 'kind'>) => void
  pending?: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {open && <LineForm kind={kind} categories={categories} initial={initial} saveLabel={saveLabel} onSave={onSave} pending={pending} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function LineForm({
  kind,
  categories,
  initial,
  saveLabel,
  onSave,
  pending,
  onCancel,
}: {
  kind: DesignListKind
  categories: DesignCategory[]
  initial: LineDraft
  saveLabel: string
  onSave: (input: Omit<DrawingLineInput, 'kind'>) => void
  pending?: boolean
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<LineDraft>(initial)
  const cats = categories.filter((c) => c.kind === kind)
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ text: draft.text, hint: draft.hint, categoryId: draft.categoryId, phase: kind === 'check' ? draft.phase : null })
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="line-text">{kind === 'check' ? 'Checklist line' : 'Did you think about'}</Label>
        <Input id="line-text" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} autoFocus />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="line-hint">Hint (optional)</Label>
        <Input id="line-hint" value={draft.hint} onChange={(e) => setDraft({ ...draft, hint: e.target.value })} placeholder="How to check it, or why it matters" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="line-category">Category</Label>
          <NativeSelect id="line-category" value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}>
            {cats.map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {kind === 'check' && (
          <div className="grid gap-1.5">
            <Label htmlFor="line-phase">Phase</Label>
            <NativeSelect id="line-phase" value={draft.phase ?? ''} onChange={(e) => setDraft({ ...draft, phase: e.target.value as DrawingPhase })}>
              {DRAWING_PHASES.map((p) => (
                <NativeSelectOption key={p} value={p}>
                  {DRAWING_PHASE_LABEL[p]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !draft.text.trim()}>
          {saveLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
