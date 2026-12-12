import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  addDesignCategory,
  addDesignDefault,
  deleteDesignCategory,
  DESIGN_LIST_LABEL,
  DRAWING_PHASE_LABEL,
  moveDesignDefault,
  renameDesignCategory,
  setDesignDefaultHidden,
  updateDesignDefault,
  type DesignDefaultRow,
} from '@/data/api'
import { DRAWING_PHASES, type DesignCategory, type DesignListKind } from '@/data/types'
import { cn } from '@/lib/utils'
import { LineDialog } from '../drawings/LineDialog'
import { useDesignDefaults } from '../drawings/hooks'
import { useAdminAction } from './hooks'

/**
 * Company defaults for the Drawings tab: the drawing QC checklist by phase and
 * the "Did you think about?" prompts, each with categories. New projects copy
 * these; a project can then add, edit or remove its own lines.
 */
export function DrawingDefaultsTab() {
  const [kind, setKind] = useState<DesignListKind>('check')
  const { data, isLoading } = useDesignDefaults(kind)
  const [adding, setAdding] = useState(false)
  const add = useAdminAction(addDesignDefault, (d) => `Added ${d.text}`)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Default list">
          {(['check', 'prompt'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn('rounded-md px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground', kind === k && 'bg-secondary text-foreground')}
            >
              {DESIGN_LIST_LABEL[k]}
            </button>
          ))}
        </div>
        <p className="max-w-xl flex-1 text-sm text-muted-foreground">
          New projects start with these. Projects that already have the list see new lines as an offer to add them. Hidden lines are not offered.
        </p>
        <Button size="sm" onClick={() => setAdding(true)} disabled={!data?.categories.length}>
          <Plus /> Add a default
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="gap-0 overflow-hidden py-0">
          {isLoading || !data ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-6" />
              ))}
            </div>
          ) : (
            <DefaultsList kind={kind} categories={data.categories} rows={data.defaults} />
          )}
        </Card>
        {data && <CategoriesCard kind={kind} categories={data.categories} rows={data.defaults} />}
      </div>

      {data && data.categories[0] && (
        <LineDialog
          open={adding}
          onOpenChange={setAdding}
          kind={kind}
          categories={data.categories}
          initial={{ text: '', hint: '', categoryId: data.categories[0].id, phase: kind === 'check' ? 'in_progress' : null }}
          title={`Add to ${DESIGN_LIST_LABEL[kind]}`}
          description="Company wide. Every project can add it from its Drawings tab."
          saveLabel="Add default"
          pending={add.isPending}
          onSave={(input) => add.mutate([{ ...input, kind }], { onSuccess: () => setAdding(false) })}
        />
      )}
    </div>
  )
}

function DefaultsList({ kind, categories, rows }: { kind: DesignListKind; categories: DesignCategory[]; rows: DesignDefaultRow[] }) {
  const groups =
    kind === 'check'
      ? DRAWING_PHASES.map((p) => ({ key: p, title: DRAWING_PHASE_LABEL[p], rows: rows.filter((r) => r.phase === p) }))
      : categories.map((c) => ({ key: c.id, title: c.name, rows: rows.filter((r) => r.categoryId === c.id) }))
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  return (
    <div className="divide-y">
      {groups
        .filter((g) => g.rows.length)
        .map((g) => (
          <section key={g.key} aria-label={g.title}>
            <div className="flex items-center gap-3 bg-muted/40 px-4 py-2">
              <h3 className="text-sm font-semibold">{g.title}</h3>
              <span className="text-xs text-muted-foreground tabular-nums">{g.rows.filter((r) => !r.hidden).length} lines</span>
            </div>
            <ul className="divide-y">
              {g.rows.map((row) => (
                <DefaultRow key={row.id} row={row} categories={categories} categoryName={kind === 'check' ? catName.get(row.categoryId) : undefined} />
              ))}
            </ul>
          </section>
        ))}
    </div>
  )
}

function DefaultRow({ row, categories, categoryName }: { row: DesignDefaultRow; categories: DesignCategory[]; categoryName?: string }) {
  const [editing, setEditing] = useState(false)
  const move = useAdminAction(moveDesignDefault)
  const hide = useAdminAction(setDesignDefaultHidden, () => (row.hidden ? 'Shown again' : 'Hidden from new projects'))
  const update = useAdminAction(updateDesignDefault, () => 'Saved')
  return (
    <li className={cn('flex items-start gap-2 px-4 py-2', row.hidden && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <div className={cn('text-sm', row.hidden && 'line-through')}>{row.text}</div>
        <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {categoryName && <span>{categoryName}</span>}
          {row.hint && <span>{row.hint}</span>}
          <span>
            On {row.projects} {row.projects === 1 ? 'project' : 'projects'}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center">
        <Button size="icon-xs" variant="ghost" aria-label={`Move up: ${row.text}`} onClick={() => move.mutate([row.id, 'up'])}>
          <ArrowUp />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={`Move down: ${row.text}`} onClick={() => move.mutate([row.id, 'down'])}>
          <ArrowDown />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={`Edit: ${row.text}`} onClick={() => setEditing(true)}>
          <Pencil />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={`${row.hidden ? 'Show' : 'Hide'}: ${row.text}`} onClick={() => hide.mutate([row.id, !row.hidden])}>
          {row.hidden ? <Eye /> : <EyeOff />}
        </Button>
      </div>
      <LineDialog
        open={editing}
        onOpenChange={setEditing}
        kind={row.kind}
        categories={categories}
        initial={{ text: row.text, hint: row.hint, categoryId: row.categoryId, phase: row.phase }}
        title="Edit default"
        description="Changes the default for new projects. Projects that already copied it keep their own wording."
        saveLabel="Save"
        pending={update.isPending}
        onSave={(input) => update.mutate([row.id, input], { onSuccess: () => setEditing(false) })}
      />
    </li>
  )
}

function CategoriesCard({ kind, categories, rows }: { kind: DesignListKind; categories: DesignCategory[]; rows: DesignDefaultRow[] }) {
  const [draft, setDraft] = useState('')
  const add = useAdminAction(addDesignCategory, (c) => `Added ${c.name}`)
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="font-display text-base">Categories</CardTitle>
        <CardDescription>Group the {kind === 'check' ? 'checklist' : 'prompts'}. Delete works once a category is empty.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="divide-y rounded-lg border">
          {categories.map((c) => (
            <CategoryRow key={c.id} cat={c} count={rows.filter((r) => r.categoryId === c.id).length} />
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (draft.trim()) add.mutate([kind, draft], { onSuccess: () => setDraft('') })
          }}
        >
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="New category" aria-label="New category" className="h-8" />
          <Button type="submit" size="sm" variant="outline" disabled={!draft.trim() || add.isPending}>
            Add
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function CategoryRow({ cat, count }: { cat: DesignCategory; count: number }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(cat.name)
  const rename = useAdminAction(renameDesignCategory, () => 'Renamed')
  const remove = useAdminAction(deleteDesignCategory, () => `Deleted ${cat.name}`)
  return (
    <li className="flex items-center gap-2 px-3 py-1.5">
      {editing ? (
        <form
          className="flex flex-1 items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            rename.mutate([cat.id, name], { onSuccess: () => setEditing(false) })
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} aria-label={`Rename ${cat.name}`} className="h-7" autoFocus />
          <Button type="submit" size="icon-xs" variant="ghost" aria-label="Save name">
            <Check />
          </Button>
          <Button type="button" size="icon-xs" variant="ghost" aria-label="Cancel" onClick={() => setEditing(false)}>
            <X />
          </Button>
        </form>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-sm">{cat.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
          <Button size="icon-xs" variant="ghost" aria-label={`Rename ${cat.name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label={`Delete ${cat.name}`} disabled={count > 0} onClick={() => remove.mutate([cat.id])}>
            <Trash2 />
          </Button>
        </>
      )}
    </li>
  )
}
