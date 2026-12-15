import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectGroup, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import type { Id } from '@/data/types'
import { cn } from '@/lib/utils'
import { useApplyTemplate, useChecklistTemplates, useProjectLocations } from './hooks'
import { CATEGORY_ICON } from './parts'
import { projectRefOf } from '@/lib/projectRef'

/** Pick a DPC template and the room it covers. Opens the new checklist when done. */
export function ApplyTemplateDialog({
  projectId,
  open,
  onOpenChange,
  defaultLocationId = '',
}: {
  projectId: Id
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultLocationId?: Id
}) {
  const { data: templates } = useChecklistTemplates()
  const { data: locations = [] } = useProjectLocations(projectId)
  const apply = useApplyTemplate()
  const navigate = useNavigate()
  const [templateId, setTemplateId] = useState('')
  const [locationId, setLocationId] = useState(defaultLocationId)
  const [scope, setScope] = useState('')

  const buildings = [...new Set(locations.map((l) => l.building))]
  const ready = !!templateId

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready) return
    const c = await apply.mutateAsync({ projectId, templateId, locationId: locationId || null, scope })
    const room = locations.find((l) => l.id === locationId)?.room ?? 'the whole site'
    toast.success(`${c.name} checklist added for ${room}`)
    onOpenChange(false)
    setTemplateId('')
    setScope('')
    navigate(`/projects/${projectRefOf(projectId)}/checklists/${c.id}`)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="font-display">Start a commissioning checklist</DialogTitle>
            <DialogDescription>Templates follow the DPC commissioning workbook, one per discipline. Most run for the whole site. Tasks are copied, so later template edits do not change this checklist.</DialogDescription>
          </DialogHeader>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Template</legend>
            {!templates ? (
              <Skeleton className="h-40 rounded-2xl" />
            ) : (
              templates.map((t) => {
                const Icon = CATEGORY_ICON[t.category]
                const lines = t.sections.reduce((n, s) => n + s.lines.length, 0)
                const selected = t.id === templateId
                return (
                  <label
                    key={t.id}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition hover:bg-muted/50',
                      selected && 'border-div-blue bg-div-blue/5 ring-1 ring-div-blue',
                    )}
                  >
                    <input type="radio" name="template" value={t.id} checked={selected} onChange={() => setTemplateId(t.id)} className="sr-only" />
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-div-blue-deep dark:text-div-blue">
                      <Icon className="size-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold">{t.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {lines} tasks
                        </span>
                      </span>
                      <span className="block text-xs text-muted-foreground">{t.description}</span>
                    </span>
                  </label>
                )
              })
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5 [&>[data-slot=search-select]]:w-full">
              <Label htmlFor="cl-room">Where</Label>
              <SearchSelect id="cl-room" value={locationId} onChange={(e) => setLocationId(e.target.value)} className="h-10 text-base md:h-9 md:text-sm">
                <SearchSelectOption value="">Whole site</SearchSelectOption>
                {buildings.map((b) => (
                  <SearchSelectGroup key={b} label={b}>
                    {locations
                      .filter((l) => l.building === b)
                      .map((l) => (
                        <SearchSelectOption key={l.id} value={l.id}>
                          {l.room}
                        </SearchSelectOption>
                      ))}
                  </SearchSelectGroup>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cl-scope">Scope (optional)</Label>
              <Input id="cl-scope" value={scope} onChange={(e) => setScope(e.target.value)} placeholder="AV network, ENG PC 1" className="h-10 text-base md:h-9 md:text-sm" />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || apply.isPending}>
              Start checklist
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
