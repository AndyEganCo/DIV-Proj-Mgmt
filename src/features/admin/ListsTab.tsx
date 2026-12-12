import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { addLookupValue, LOOKUP_LISTS, moveLookupValue, renameLookupValue, setLookupHidden, type LookupAdminRow } from '@/data/api'
import type { Id, LookupListName } from '@/data/types'
import { cn } from '@/lib/utils'
import { useAdminAction, useAllProjects, useLookupValues } from './hooks'

const COMPANY = 'company'

export function ListsTab() {
  const [scope, setScope] = useState<string>(COMPANY)
  const { data: projects = [] } = useAllProjects()
  const projectId = scope === COMPANY ? null : scope
  const project = projects.find((p) => p.id === projectId)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="list-scope">Scope</Label>
          <NativeSelect id="list-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="min-w-64">
            <NativeSelectOption value={COMPANY}>Company wide</NativeSelectOption>
            {projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.code} {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <p className="max-w-xl flex-1 text-sm text-muted-foreground">
          {project
            ? `Values added here show only on ${project.name}, after the company wide values.`
            : 'Company wide values show on every project. Hidden values stay on existing issues but are not offered for new ones.'}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {LOOKUP_LISTS.map((l) => (
          <ListCard key={`${l.list}-${scope}`} list={l.list} label={l.label} singular={l.singular} projectId={projectId} />
        ))}
      </div>
    </div>
  )
}

function ListCard({ list, label, singular, projectId }: { list: LookupListName; label: string; singular: string; projectId: Id | null }) {
  const { data: rows, isLoading } = useLookupValues(list, projectId)
  const [draft, setDraft] = useState('')
  const add = useAdminAction(addLookupValue, (v) => `Added ${v.value}`)
  const visible = rows?.filter((r) => !r.hidden).length ?? 0

  const submit = () => {
    if (!draft.trim()) return
    add.mutate([{ list, value: draft, projectId }], { onSuccess: () => setDraft('') })
  }

  return (
    <Card className="gap-4 rounded-3xl">
      <CardHeader>
        <CardTitle className="font-display">{label}</CardTitle>
        <CardDescription>
          {rows ? `${visible} in use${rows.length > visible ? `, ${rows.length - visible} hidden` : ''}` : ' '}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="divide-y rounded-2xl border">
          {isLoading && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="m-3 h-5" />)}
          {rows?.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">No {singular} values for this project yet.</li>}
          {rows?.map((row, i) => <ValueRow key={row.id} row={row} first={i === 0} last={i === rows.length - 1} />)}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`New ${singular}`} aria-label={`New ${singular}`} />
          <Button type="submit" variant="outline" disabled={!draft.trim() || add.isPending}>
            <Plus /> Add
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function ValueRow({ row, first, last }: { row: LookupAdminRow; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(row.value)
  const rename = useAdminAction(renameLookupValue, (r) =>
    r.issuesUpdated ? `Renamed. ${r.issuesUpdated} ${r.issuesUpdated === 1 ? 'issue' : 'issues'} updated.` : 'Renamed',
  )
  const move = useAdminAction(moveLookupValue)
  const hide = useAdminAction(setLookupHidden, () => (row.hidden ? `${row.value} is back in pickers` : `${row.value} hidden`))

  if (editing)
    return (
      <li className="px-2 py-1.5">
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            rename.mutate([row.id, text], { onSuccess: () => setEditing(false) })
          }}
        >
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
            aria-label={`Rename ${row.value}`}
            className="h-8"
          />
          <Button type="submit" size="icon-sm" variant="ghost" aria-label="Save" disabled={rename.isPending}>
            <Check />
          </Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancel" onClick={() => setEditing(false)}>
            <X />
          </Button>
        </form>
      </li>
    )

  return (
    <li className="group flex items-center gap-2 py-1.5 pr-1.5 pl-3">
      <div className={cn('min-w-0 flex-1', row.hidden && 'text-muted-foreground')}>
        <div className={cn('text-sm leading-snug font-medium break-words', row.hidden && 'line-through decoration-muted-foreground/50')}>{row.value}</div>
        <div className="text-xs text-muted-foreground">
          {row.usage} {row.usage === 1 ? 'issue' : 'issues'}
        </div>
      </div>
      {row.hidden && <Badge variant="outline">Hidden</Badge>}
      <div className="flex shrink-0 items-center [&_button]:size-7">
        <Button size="icon-sm" variant="ghost" aria-label={`Move ${row.value} up`} disabled={first || move.isPending} onClick={() => move.mutate([row.id, 'up'])}>
          <ArrowUp />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={`Move ${row.value} down`} disabled={last || move.isPending} onClick={() => move.mutate([row.id, 'down'])}>
          <ArrowDown />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Rename ${row.value}`}
          onClick={() => {
            setText(row.value)
            setEditing(true)
          }}
        >
          <Pencil />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={row.hidden ? `Show ${row.value}` : `Hide ${row.value}`} onClick={() => hide.mutate([row.id, !row.hidden])}>
          {row.hidden ? <Eye /> : <EyeOff />}
        </Button>
      </div>
    </li>
  )
}
