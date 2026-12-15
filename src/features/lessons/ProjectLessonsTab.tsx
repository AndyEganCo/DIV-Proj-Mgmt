import { Plus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useProject } from '@/features/projects/hooks'
import { useProjectLessons, useProjectTemplates, useSaveTemplate } from './hooks'
import { AddLessonDialog, ApplyTemplateDialog, LessonCard } from './parts'
import { useProjectId } from '@/features/projects/ProjectRefRoute'

function SaveTemplateDialog({
  projectId,
  defaultName,
  open,
  onOpenChange,
}: {
  projectId: string
  defaultName: string
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const save = useSaveTemplate()
  const [name, setName] = useState(defaultName)
  const [description, setDescription] = useState('')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const t = await save.mutateAsync({ projectId, name, description })
            toast.success(`Saved ${t.name}`, {
              description: `${t.checklistTemplateIds.length} checklists, ${t.milestones.length} milestones, ${t.risks.length} risks, ${t.lessonIds.length} lessons`,
            })
            onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Save this job as a template</DialogTitle>
            <DialogDescription>
              Keeps its checklists, milestone durations, medium and high risks, and lessons for the next similar job.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="tpl-name">Name</Label>
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tpl-desc">Description</Label>
            <Textarea
              id="tpl-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Systems and size, so people can pick the right one"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || save.isPending}>
              Save template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** /projects/:projectId/lessons */
export function ProjectLessonsTab() {
  const projectId = useProjectId() ?? ''
  const { data: project } = useProject(projectId)
  const { data, isLoading } = useProjectLessons(projectId)
  const { data: templates = [] } = useProjectTemplates()
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [applying, setApplying] = useState(false)
  if (isLoading || !data || !project) return <Skeleton className="h-80 rounded-xl" />
  const early = project.stage === 'handoff' || project.stage === 'engineering'
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">Lessons from past jobs that fit this one, and what this job is teaching us.</p>
        <div className="flex flex-wrap gap-2">
          {early ? (
            <Button variant="outline" onClick={() => setApplying(true)}>
              Start from a template
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setSaving(true)}>
              Save as template
            </Button>
          )}
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add lesson
          </Button>
        </div>
      </div>
      <section className="grid gap-3">
        <h2 className="text-sm font-semibold">Worth knowing for this job</h2>
        {data.worthKnowing.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">Nothing from past jobs fits this stage yet.</Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.worthKnowing.map((l) => (
              <LessonCard key={l.id} l={l} />
            ))}
          </div>
        )}
      </section>
      <section className="grid gap-3">
        <h2 className="text-sm font-semibold">From this job</h2>
        {data.fromThisJob.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">No lessons logged on this job yet. Add one while it is fresh.</Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.fromThisJob.map((l) => (
              <LessonCard key={l.id} l={l} showProject={false} />
            ))}
          </div>
        )}
      </section>
      <AddLessonDialog open={adding} onOpenChange={setAdding} projectId={projectId} />
      {saving && <SaveTemplateDialog projectId={projectId} defaultName={project.name} open onOpenChange={setSaving} />}
      {applying && <ApplyTemplateDialog projectId={projectId} templates={templates} open onOpenChange={setApplying} />}
    </div>
  )
}
