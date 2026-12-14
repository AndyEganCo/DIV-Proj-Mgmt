import { ArrowDown, ArrowUp, FolderKanban } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { isAdmin, type ProjectSummary } from '@/data/api'
import { cn } from '@/lib/utils'
import { AddProjectButton } from './AddProjectDialog'
import { useProjects } from './hooks'
import { ImportProjectsButton } from './ImportProjectsDialog'

type SortKey = 'number' | 'name' | 'client' | 'status' | 'pm' | 'openIssues'
type Sort = { key: SortKey; dir: 'asc' | 'desc' }

const SORTS: { key: SortKey; label: string; dir: Sort['dir'] }[] = [
  { key: 'number', label: 'D365 Project ID', dir: 'asc' },
  { key: 'name', label: 'Name', dir: 'asc' },
  { key: 'client', label: 'Client', dir: 'asc' },
  { key: 'status', label: 'D365 status', dir: 'asc' },
  { key: 'pm', label: 'Program manager', dir: 'asc' },
  { key: 'openIssues', label: 'Most open issues', dir: 'desc' },
]

const PAGE = 100

const sortValue = (p: ProjectSummary, key: SortKey): string | number => {
  switch (key) {
    case 'number':
      return p.number
    case 'name':
      return p.name
    case 'client':
      return p.client.name
    case 'status':
      return p.d365?.status ?? ''
    case 'pm':
      return p.d365?.programManager ?? ''
    case 'openIssues':
      return p.openIssues
  }
}

/** Sorts projects. Blanks go last either way, ties fall back to the project ID. */
export function sortProjects(list: ProjectSummary[], { key, dir }: Sort): ProjectSummary[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    const x = sortValue(a, key)
    const y = sortValue(b, key)
    if (x === '' && y !== '') return 1
    if (y === '' && x !== '') return -1
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })
    return c * sign || a.number.localeCompare(b.number)
  })
}

/** Every word typed must match the project ID, name, client, PM, coordinator or D365 status. */
export function filterProjects(list: ProjectSummary[], q: string, status: string): ProjectSummary[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((p) => {
    if (status && (p.d365?.status ?? '') !== status) return false
    const hay = [p.number, p.name, p.client.name, p.d365?.programManager, p.d365?.coordinator, p.d365?.status].filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/**
 * The beta's projects page: every project the person can see, with its D365 fields.
 * Search, a D365 status filter and sort on any column, built for a list of 1,000 plus projects.
 * Admins add projects one at a time or from a D365 Projects export.
 */
export function ProjectListPage() {
  const { data: projects, isLoading } = useProjects()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'number', dir: 'asc' })
  const [limit, setLimit] = useState(PAGE)
  const admin = isAdmin()
  const statuses = useMemo(() => [...new Set((projects ?? []).map((p) => p.d365?.status).filter((s): s is string => !!s))].sort(), [projects])
  const matched = useMemo(() => sortProjects(filterProjects(projects ?? [], q, status), sort), [projects, q, status, sort])
  const shown = matched.slice(0, limit)
  const sortBy = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: SORTS.find((x) => x.key === key)!.dir }))
  const head = (key: SortKey, label: string, className?: string) => (
    <TableHead className={className} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => sortBy(key)}
        className={cn('-mx-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground', sort.key === key && 'text-foreground')}
      >
        {label}
        {sort.key === key && (sort.dir === 'asc' ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />)}
      </button>
    </TableHead>
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Projects"
        description={admin ? 'Every project in the hub. Add them from a D365 Projects export.' : 'The projects you are on.'}
        actions={
          admin ? (
            <div className="flex gap-2">
              <AddProjectButton />
              <ImportProjectsButton />
            </div>
          ) : undefined
        }
      />
      {isLoading ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : !projects?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <span className="flex size-10 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
              <FolderKanban className="size-5" />
            </span>
            <div className="font-display font-semibold">No projects yet</div>
            <p className="max-w-sm text-sm text-muted-foreground">
              {admin ? 'Import a D365 Projects export, or add one project by its D365 Project ID.' : 'An admin adds you to a project team. Projects show here once you are on one.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Input
              type="search"
              aria-label="Find a project"
              placeholder="Find by ID, name, client or PM"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setLimit(PAGE)
              }}
              className="sm:max-w-sm"
            />
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <SearchSelect
                aria-label="D365 status"
                value={status}
                onValueChange={(v) => {
                  setStatus(v)
                  setLimit(PAGE)
                }}
                className="w-full sm:w-44"
              >
                <SearchSelectOption value="">All statuses</SearchSelectOption>
                {statuses.map((s) => (
                  <SearchSelectOption key={s} value={s}>
                    {s}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
              <SearchSelect
                aria-label="Sort by"
                value={sort.key}
                onValueChange={(v) => setSort({ key: v as SortKey, dir: SORTS.find((x) => x.key === v)!.dir })}
                className="w-full sm:w-48"
              >
                {SORTS.map((o) => (
                  <SearchSelectOption key={o.key} value={o.key}>
                    Sort: {o.label}
                  </SearchSelectOption>
                ))}
              </SearchSelect>
            </div>
            <div className="text-xs text-muted-foreground sm:ml-auto" aria-live="polite">
              {matched.length === projects.length ? `${projects.length} projects` : `${matched.length} of ${projects.length} projects`}
            </div>
          </div>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {head(sort.key === 'name' ? 'name' : 'number', sort.key === 'name' ? 'Project, by name' : 'Project')}
                  {head('client', 'Client', 'max-md:hidden')}
                  {head('status', 'D365 status', 'max-lg:hidden')}
                  {head('pm', 'Program manager', 'max-lg:hidden')}
                  {head('openIssues', 'Open issues', 'text-right')}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="max-w-0 min-w-48 whitespace-normal">
                      <Link to={`/projects/${p.id}`} className="font-medium text-div-blue-deep hover:underline dark:text-div-blue">
                        {p.name}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{p.number}</div>
                      <div className="text-xs text-muted-foreground md:hidden">{p.client.name}</div>
                    </TableCell>
                    <TableCell className="max-md:hidden whitespace-normal">{p.client.name}</TableCell>
                    <TableCell className="max-lg:hidden">{p.d365?.status ?? <span className="text-muted-foreground">Not imported</span>}</TableCell>
                    <TableCell className="max-lg:hidden">{p.d365?.programManager ?? ''}</TableCell>
                    <TableCell className="text-right font-mono">{p.openIssues}</TableCell>
                  </TableRow>
                ))}
                {!shown.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                      No project matches{q ? ` "${q}"` : ''}{status ? ` with status ${status}` : ''}.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
          {matched.length > shown.length && (
            <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
              Showing {shown.length} of {matched.length}.
              <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
