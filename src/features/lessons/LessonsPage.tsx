import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Skeleton } from '@/components/ui/skeleton'
import type { TemplateRow } from '@/data/api'
import { LESSON_PHASES, type LessonPhase } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useLessons, useProjectTemplates } from './hooks'
import { AddLessonDialog, ApplyTemplateDialog, LessonCard } from './parts'
import { projectRefOf } from '@/lib/projectRef'

function Library() {
  const [q, setQ] = useState('')
  const [phase, setPhase] = useState<LessonPhase | ''>('')
  const { data, isLoading } = useLessons({ q, phase })
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Search lessons"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search lessons, systems"
          />
        </div>
        <SearchSelect aria-label="Phase" value={phase} onChange={(e) => setPhase(e.target.value as LessonPhase | '')}>
          <SearchSelectOption value="">All phases</SearchSelectOption>
          {LESSON_PHASES.map((p) => (
            <SearchSelectOption key={p} value={p}>
              {p}
            </SearchSelectOption>
          ))}
        </SearchSelect>
      </div>
      {isLoading || !data ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : data.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">No lessons match.</Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((l) => (
            <LessonCard key={l.id} l={l} />
          ))}
        </div>
      )}
    </div>
  )
}

function Templates() {
  const { data, isLoading } = useProjectTemplates()
  const [applying, setApplying] = useState<TemplateRow | null>(null)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {data.map((t) => (
        <Card key={t.id} className="gap-2 p-4">
          <div className="text-xs text-muted-foreground">{t.venueType}</div>
          <div className="font-display text-base font-bold text-div-navy dark:text-white">{t.name}</div>
          <p className="text-sm text-muted-foreground">{t.description}</p>
          <div className="grid gap-0.5 text-xs text-muted-foreground">
            <div>Checklists: {t.checklistNames.join(', ') || 'none'}</div>
            <div>Milestones: {t.milestones.map((m) => m.name).join(', ')}</div>
            <div>
              {t.risks.length} starting risks, {t.lessonIds.length} lessons
              {t.source && (
                <>
                  {' · from '}
                  <Link className="hover:underline" to={`/projects/${projectRefOf(t.source.id)}`}>
                    {t.source.code}
                  </Link>
                </>
              )}
              {`, saved ${formatDate(t.createdAt.slice(0, 10), 'MMM d')}`}
            </div>
          </div>
          <div>
            <Button size="sm" variant="outline" onClick={() => setApplying(t)}>
              Use for a new job
            </Button>
          </div>
        </Card>
      ))}
      {applying && <ApplyTemplateDialog key={applying.id} template={applying} open onOpenChange={(o) => !o && setApplying(null)} />}
    </div>
  )
}

/** /lessons: the lessons learned library and saved project templates */
export function LessonsPage() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'templates' ? 'templates' : 'lessons'
  const [adding, setAdding] = useState(false)
  return (
    <div>
      <PageHeader
        title="Lessons and templates"
        description="What past jobs taught us, carried into the next one."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add lesson
          </Button>
        }
      />
      <div className="mb-4 inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Lessons views">
        {(['lessons', 'templates'] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setParams(v === 'lessons' ? {} : { view: v }, { replace: true })}
            className={cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground', view === v && 'bg-secondary text-foreground')}
          >
            {v === 'lessons' ? 'Lessons learned' : 'Project templates'}
          </button>
        ))}
      </div>
      {view === 'lessons' ? <Library /> : <Templates />}
      <AddLessonDialog open={adding} onOpenChange={setAdding} />
    </div>
  )
}
