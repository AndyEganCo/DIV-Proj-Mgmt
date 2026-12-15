import { ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Textarea } from '@/components/ui/textarea'
import { getCurrentUserId, type LessonInput, type LessonRow, type TemplateRow } from '@/data/api'
import { LESSON_PHASES, type LessonPhase } from '@/data/types'
import { useProjects } from '@/features/projects/hooks'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useApplyProjectTemplate, useCreateLesson, useToggleHelpful } from './hooks'
import { projectRefOf } from '@/lib/projectRef'

export function LessonCard({ l, showProject = true }: { l: LessonRow; showProject?: boolean }) {
  const toggle = useToggleHelpful()
  const mine = l.helpfulIds.includes(getCurrentUserId() ?? '')
  return (
    <Card className="gap-2 p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            'rounded-md px-2 py-0.5 font-medium',
            l.kind === 'Repeat' ? 'bg-div-capri/15 text-[#00776f] dark:text-div-capri' : 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
          )}
        >
          {l.kind === 'Repeat' ? 'Do again' : 'Avoid'}
        </span>
        <span className="text-muted-foreground">{l.phase}</span>
        {l.systems.length > 0 && <span className="text-muted-foreground">· {l.systems.join(', ')}</span>}
      </div>
      <div className="text-sm font-semibold">{l.title}</div>
      <p className="text-sm text-muted-foreground">{l.body}</p>
      {l.why && l.why.length > 0 && <p className="text-xs text-div-blue-deep dark:text-div-blue">{l.why.join('. ')}</p>}
      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        <UserAvatar user={l.author} className="size-6 text-[10px]" />
        <span className="min-w-0 flex-1 truncate">
          {l.author?.name}, {formatDate(l.createdAt.slice(0, 10), 'MMM d')}
          {showProject && l.project && (
            <>
              {' · '}
              <Link to={`/projects/${projectRefOf(l.project.id)}/lessons`} className="hover:underline">
                {l.project.code} {l.project.name}
              </Link>
            </>
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={mine}
          className={cn(mine && 'text-div-blue-deep dark:text-div-blue')}
          onClick={() => toggle.mutate(l.id)}
        >
          <ThumbsUp /> {l.helpful}
        </Button>
      </div>
    </Card>
  )
}

export function AddLessonDialog({ open, onOpenChange, projectId }: { open: boolean; onOpenChange: (o: boolean) => void; projectId?: string }) {
  const create = useCreateLesson()
  const { data: projects = [] } = useProjects()
  const [form, setForm] = useState<LessonInput>({ projectId: projectId ?? null, title: '', body: '', phase: 'Install', kind: 'Repeat', systems: [] })
  const [systems, setSystems] = useState('')
  const set = <K extends keyof LessonInput>(k: K, v: LessonInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            await create.mutateAsync({
              ...form,
              systems: systems
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            })
            toast.success('Lesson saved. It will show up on jobs it fits.')
            onOpenChange(false)
            setForm((f) => ({ ...f, title: '', body: '' }))
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Add a lesson</DialogTitle>
            <DialogDescription>What should the next team repeat or avoid? Tag the phase and systems so it reaches the right jobs.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="ls-title">Lesson</Label>
            <Input id="ls-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Stage racks off site" required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ls-body">What happened</Label>
            <Textarea id="ls-body" rows={3} value={form.body} onChange={(e) => set('body', e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ls-phase">Phase</Label>
              <SearchSelect id="ls-phase" className="w-full" value={form.phase} onChange={(e) => set('phase', e.target.value as LessonPhase)}>
                {LESSON_PHASES.map((p) => (
                  <SearchSelectOption key={p} value={p}>
                    {p}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ls-kind">Type</Label>
              <SearchSelect id="ls-kind" className="w-full" value={form.kind} onChange={(e) => set('kind', e.target.value as LessonInput['kind'])}>
                <SearchSelectOption value="Repeat">Do again</SearchSelectOption>
                <SearchSelectOption value="Avoid">Avoid</SearchSelectOption>
              </SearchSelect>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ls-systems">Systems</Label>
            <Input id="ls-systems" value={systems} onChange={(e) => setSystems(e.target.value)} placeholder="Network, Audio DSP" />
          </div>
          {!projectId && (
            <div className="grid gap-1.5">
              <Label htmlFor="ls-project">From job</Label>
              <SearchSelect
                id="ls-project"
                className="w-full"
                value={form.projectId ?? ''}
                onChange={(e) => set('projectId', e.target.value || null)}
              >
                <SearchSelectOption value="">General, not one job</SearchSelectOption>
                {projects.map((p) => (
                  <SearchSelectOption key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.title.trim() || create.isPending}>
              Save lesson
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ApplyTemplateDialog({
  template,
  projectId,
  templates,
  open,
  onOpenChange,
}: {
  template?: TemplateRow
  projectId?: string
  templates?: TemplateRow[]
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const apply = useApplyProjectTemplate()
  const { data: projects = [] } = useProjects()
  const [pid, setPid] = useState(projectId ?? '')
  const [tid, setTid] = useState(template?.id ?? '')
  const chosen = template ?? templates?.find((t) => t.id === tid)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!chosen || !pid) return
            const r = await apply.mutateAsync({ templateId: chosen.id, projectId: pid })
            toast.success(`Added ${r.checklists} checklists, ${r.milestones} milestones and ${r.risks} risks`, {
              description: 'Anything the job already had was left alone',
            })
            onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display">Start a job from a template</DialogTitle>
            <DialogDescription>
              Adds the template's checklists, milestones and starting risks. Anything already on the job is skipped.
            </DialogDescription>
          </DialogHeader>
          {!template && (
            <div className="grid gap-1.5">
              <Label htmlFor="apt-template">Template</Label>
              <SearchSelect id="apt-template" className="w-full" value={tid} onChange={(e) => setTid(e.target.value)}>
                <SearchSelectOption value="">Pick a template</SearchSelectOption>
                {templates?.map((t) => (
                  <SearchSelectOption key={t.id} value={t.id}>
                    {t.name}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
          )}
          {!projectId && (
            <div className="grid gap-1.5">
              <Label htmlFor="apt-project">Project</Label>
              <SearchSelect id="apt-project" className="w-full" value={pid} onChange={(e) => setPid(e.target.value)}>
                <SearchSelectOption value="">Pick a project</SearchSelectOption>
                {projects
                  .filter((p) => p.stage === 'handoff' || p.stage === 'engineering')
                  .map((p) => (
                    <SearchSelectOption key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </SearchSelectOption>
                  ))}
              </SearchSelect>
            </div>
          )}
          {chosen && (
            <div className="grid gap-1 rounded-lg border p-3 text-xs text-muted-foreground">
              <div>
                {chosen.checklistNames.length} checklists: {chosen.checklistNames.join(', ')}
              </div>
              <div>
                {chosen.milestones.length} milestones, {chosen.risks.length} starting risks, {chosen.lessonIds.length} lessons
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!chosen || !pid || apply.isPending}>
              Apply template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
