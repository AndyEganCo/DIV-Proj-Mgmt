import { Check, ChevronRight, Minus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { getCurrentUserId, RESULT_LABEL, WHOLE_SITE, type ChecklistSummary } from '@/data/api'
import type { ChecklistItem, User } from '@/data/types'
import { cn } from '@/lib/utils'
import { useProjectChecklistTasks, useUpdateLine } from './hooks'
import { AssigneeChip, CATEGORY_ICON } from './parts'

type Filter = 'open' | 'all' | 'mine'

/**
 * Every task on the project in one list, grouped by checklist, so nobody has to open each
 * discipline to see what is left or who has it. Tick tasks here; open one for notes and problems.
 */
export function AllTasks({ projectId }: { projectId: string }) {
  const { data, isLoading } = useProjectChecklistTasks(projectId)
  const [filter, setFilter] = useState<Filter>('open')
  const [query, setQuery] = useState('')
  if (isLoading || !data) return <Skeleton className="h-96 rounded-xl" />

  const me = getCurrentUserId()
  const q = query.trim().toLowerCase()
  const keep = (i: ChecklistItem) => {
    if (filter === 'open' && i.result && !(i.result === 'fail' && !i.issueId)) return false
    if (filter === 'mine' && i.assignee?.userId !== me) return false
    if (q && ![i.text, i.sectionTitle, i.assignee?.name ?? ''].some((t) => t.toLowerCase().includes(q))) return false
    return true
  }
  const all = data.checklists.flatMap((s) => s.checklist.items)
  const counts: Record<Filter, number> = {
    open: all.filter((i) => !i.result || (i.result === 'fail' && !i.issueId)).length,
    all: all.length,
    mine: all.filter((i) => i.assignee?.userId === me).length,
  }
  const lists = data.checklists.map((s) => ({ s, items: s.checklist.items.filter(keep) })).filter((x) => x.items.length)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Show items" className="inline-flex rounded-lg border p-0.5">
          {(
            [
              ['open', 'Open'],
              ['all', 'All'],
              ['mine', 'Mine'],
            ] as [Filter, string][]
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={filter === v}
              aria-label={`${label} ${counts[v]}`}
              onClick={() => setFilter(v)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:h-7',
                filter === v ? 'bg-div-navy text-white dark:bg-white dark:text-div-navy' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label} <span className="tabular-nums opacity-70">{counts[v]}</span>
            </button>
          ))}
        </div>
        <Input
          type="search"
          aria-label="Search items"
          placeholder="Search items or people"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-9 min-w-0 flex-1 text-base sm:max-w-64 md:text-sm"
        />
      </div>

      {lists.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          {filter === 'open' && !q ? 'Every item is checked.' : 'No items match.'}
        </p>
      ) : (
        lists.map(({ s, items }) => <ChecklistTasks key={s.checklist.id} s={s} items={items} users={data.users} canEdit={data.canEdit} />)
      )}
    </div>
  )
}

function ChecklistTasks({ s, items, users, canEdit }: { s: ChecklistSummary; items: ChecklistItem[]; users: Record<string, User>; canEdit: boolean }) {
  const c = s.checklist
  const Icon = CATEGORY_ICON[c.category]
  const place = [s.location?.room, c.scope].filter(Boolean).join(', ') || WHOLE_SITE
  return (
    <Card className="gap-0 overflow-hidden rounded-xl py-0" aria-label={`${c.name}, ${place}`}>
      <Link to={c.id} className="flex items-center gap-2 border-b px-3 py-2.5 hover:bg-muted/60 sm:px-4">
        <Icon className="size-4 shrink-0 text-div-blue-deep dark:text-div-blue" aria-hidden />
        <span className="truncate font-display text-sm font-bold">{c.name}</span>
        <span className="truncate text-xs text-muted-foreground">{place}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
          {s.progress.checked} of {s.progress.total}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
      <ol className="divide-y">
        {items.map((item) => (
          <TaskRow key={item.id} checklistId={c.id} item={item} user={item.assignee?.userId ? users[item.assignee.userId] : null} canEdit={canEdit} />
        ))}
      </ol>
    </Card>
  )
}

function TaskRow({ checklistId, item, user, canEdit }: { checklistId: string; item: ChecklistItem; user: User | null; canEdit: boolean }) {
  const update = useUpdateLine(checklistId)
  const checked = item.result === 'pass' || item.result === 'na'
  return (
    <li className="flex min-h-12 items-center gap-1 pr-3 sm:min-h-10">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.result === 'fail' ? 'mixed' : item.result ? 'true' : 'false'}
        aria-readonly={!canEdit || undefined}
        aria-label={item.text}
        title={item.result ? RESULT_LABEL[item.result] : 'Mark done'}
        onClick={() => canEdit && update.mutate({ itemId: item.id, patch: { result: item.result ? null : 'pass' } })}
        className="group/toggle flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-1 sm:size-9"
      >
        <span
          className={cn(
            'flex size-5 items-center justify-center rounded-full border-2 transition-colors',
            !item.result && 'border-muted-foreground/40 group-hover/toggle:border-div-blue',
            item.result === 'pass' && 'border-div-capri bg-div-capri text-div-navy',
            item.result === 'fail' && 'border-div-red bg-div-red text-white',
            item.result === 'na' && 'border-muted-foreground/30 bg-muted text-muted-foreground',
          )}
        >
          {item.result === 'pass' && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
          {item.result === 'fail' && <X className="size-3.5" strokeWidth={3} aria-hidden />}
          {item.result === 'na' && <Minus className="size-3.5" strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <Link to={`${checklistId}#line-${item.id}`} className="min-w-0 flex-1 py-2 hover:underline">
        <span className={cn('line-clamp-2 text-sm', checked ? 'text-muted-foreground' : 'font-medium')}>{item.text}</span>
        <span className="block truncate text-xs text-muted-foreground">{item.sectionTitle}</span>
      </Link>
      <AssigneeChip assignee={item.assignee} user={user} />
    </li>
  )
}
