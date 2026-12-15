import {
  ArrowLeft,
  CalendarRange,
  ClipboardCheck,
  FileText,
  FolderKanban,
  ListChecks,
  Package,
  Plus,
  Search,
  Truck,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { useDeferredValue, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { NAV } from '@/app/nav'
import { StatusBadge } from '@/components/StatusBadge'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { Spinner } from '@/components/ui/spinner'
import { isAdmin, type SearchKind, type SearchResult } from '@/data/api'
import { NewIssueDialog } from '@/features/issue-form/NewIssueDialog'
import { useProjects } from '@/features/projects/hooks'
import { cn } from '@/lib/utils'
import { useGlobalSearch } from './hooks'
import { useProjectIdInPath } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

const KIND_ICON: Record<SearchKind, LucideIcon> = {
  issue: ListChecks,
  project: FolderKanban,
  document: FileText,
  po: Package,
  shipment: Truck,
  person: UserRound,
}

/** Same look as shadcn's CommandDialog, with roomier rows */
const PALETTE_CLASS =
  'rounded-none bg-background **:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-display [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2'

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Bold the typed words inside a result title. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 1)
  if (!tokens.length) return <>{text}</>
  const re = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi')
  const parts = text.split(re)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="bg-transparent font-semibold text-div-blue-deep dark:text-div-blue">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  )
}

function Row({ icon: Icon, children, hint }: { icon: LucideIcon; children: ReactNode; hint?: ReactNode }) {
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
        <Icon className="size-4 text-current" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {hint}
    </>
  )
}

function ResultItem({ result, query, onSelect }: { result: SearchResult; query: string; onSelect: (r: SearchResult) => void }) {
  return (
    <CommandItem value={`${result.kind}:${result.id}`} onSelect={() => onSelect(result)} className="gap-3 rounded-xl">
      <Row icon={KIND_ICON[result.kind]} hint={result.status && <StatusBadge status={result.status} className="hidden sm:inline-flex" />}>
        <div className="flex items-baseline gap-2">
          {result.ref && <span className="shrink-0 font-mono text-xs text-muted-foreground">{result.ref}</span>}
          <span className="truncate font-medium">
            <Highlight text={result.title} query={query} />
          </span>
        </div>
        <div className="truncate text-xs text-muted-foreground">{result.subtitle}</div>
      </Row>
    </CommandItem>
  )
}

interface Action {
  id: string
  label: string
  hint: string
  icon: LucideIcon
  keywords: string
  run: () => void
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const shortcutLabel = () => (isMac() ? '⌘K' : 'Ctrl K')

/**
 * Cmd K palette: search everything, plus quick actions.
 * Controlled by GlobalSearch, which owns the shortcut and the top bar trigger.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const currentProjectId = useProjectIdInPath()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState<'root' | 'punch-project'>('root')
  const [newIssueOpen, setNewIssueOpen] = useState(false)
  const deferred = useDeferredValue(query)
  const search = useGlobalSearch(page === 'root' ? deferred : '')
  const { data: projects = [] } = useProjects()

  useEffect(() => {
    if (!open) {
      setQuery('')
      setPage('root')
    }
  }, [open])

  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  const actions: Action[] = [
    {
      id: 'new-issue',
      label: 'New issue',
      hint: 'Log an issue on any project',
      icon: Plus,
      keywords: 'create add log report',
      run: () => {
        onOpenChange(false)
        setNewIssueOpen(true)
      },
    },
    {
      id: 'punch-walk',
      label: 'Start punch walk',
      hint: currentProjectId ? 'Walk this project room by room' : 'Pick a project, then walk it room by room',
      icon: ClipboardCheck,
      keywords: 'punch list walk field',
      run: () => {
        if (currentProjectId) go(`/projects/${projectRefOf(currentProjectId)}/punch/walk`)
        else {
          setQuery('')
          setPage('punch-project')
        }
      },
    },
    {
      id: 'people-board',
      label: 'Go to team schedule',
      hint: 'Who is booked where, by week',
      icon: CalendarRange,
      keywords: 'schedule people engineers booking',
      run: () => go('/schedule'),
    },
  ]

  const navItems = NAV.filter((n) => n.to !== '/schedule' && (!('adminOnly' in n) || isAdmin()))
  const q = query.trim().toLowerCase()
  const matches = (...fields: string[]) => !q || fields.some((f) => f.toLowerCase().includes(q))
  const shownActions = actions.filter((a) => matches(a.label, a.keywords))
  const shownNav = q ? navItems.filter((n) => matches(n.label)) : navItems

  const pickedProjects = projects.filter((p) => matches(p.code, p.name, p.number))
  const groups = search.data?.groups ?? []
  const searching = page === 'root' && !!q && (search.isFetching || query !== deferred)

  const shownGroups = q ? groups : []
  // A typed action name ("punch", "new issue") puts quick actions above search hits
  const actionsFirst = !!q && shownActions.some((a) => a.label.toLowerCase().includes(q))

  // cmdk keeps its highlighted row when async results replace the list; steer it to the first row instead
  const itemValues =
    page === 'punch-project'
      ? pickedProjects.map((p) => `project:${p.id}`)
      : [
          ...(actionsFirst ? shownActions.map((a) => `action:${a.id}`) : []),
          ...shownGroups.flatMap((g) => g.results.map((r) => `${r.kind}:${r.id}`)),
          ...(actionsFirst ? [] : shownActions.map((a) => `action:${a.id}`)),
          ...shownNav.map((n) => `nav:${n.to}`),
        ]
  const [selected, setSelected] = useState('')
  const firstValue = itemValues[0] ?? ''
  const listKey = itemValues.join('|')
  useEffect(() => setSelected(firstValue), [listKey, firstValue])

  const resultsBlock = shownGroups.map((g) => (
    <CommandGroup key={g.kind} heading={g.total > g.results.length ? `${g.label} (top ${g.results.length} of ${g.total})` : g.label}>
      {g.results.map((r) => (
        <ResultItem key={r.id} result={r} query={deferred} onSelect={(x) => go(x.link)} />
      ))}
    </CommandGroup>
  ))
  const actionsBlock = shownActions.length > 0 && (
    <CommandGroup key="actions" heading="Quick actions">
      {shownActions.map((a) => (
        <CommandItem key={a.id} value={`action:${a.id}`} onSelect={a.run} className="gap-3 rounded-xl">
          <Row icon={a.icon}>
            <div className="font-medium">{a.label}</div>
            <div className="truncate text-xs text-muted-foreground">{a.hint}</div>
          </Row>
        </CommandItem>
      ))}
    </CommandGroup>
  )
  const navBlock = shownNav.length > 0 && (
    <CommandGroup key="nav" heading="Go to">
      {shownNav.map((n) => (
        <CommandItem key={n.to} value={`nav:${n.to}`} onSelect={() => go(n.to)} className="gap-3 rounded-xl">
          <Row icon={n.icon}>
            <div className="font-medium">{n.label}</div>
          </Row>
        </CommandItem>
      ))}
    </CommandGroup>
  )

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={false} className="top-4 translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 sm:top-[12%] sm:max-w-xl">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <DialogDescription className="sr-only">Find any project, issue, document, PO or person</DialogDescription>
          {/* Results come ranked from the api, so cmdk's own filter is off */}
          <Command shouldFilter={false} loop value={selected} onValueChange={setSelected} className={PALETTE_CLASS}>
            <div className="flex items-center">
              {page !== 'root' && (
                <button
                  type="button"
                  onClick={() => setPage('root')}
                  className="ml-2 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                  aria-label="Back"
                >
                  <ArrowLeft className="size-4" />
                </button>
              )}
              <div className="flex-1">
                <CommandInput
                  value={query}
                  onValueChange={setQuery}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !query && page !== 'root') setPage('root')
                  }}
                  placeholder={
                    page === 'punch-project' ? 'Which project are you walking?' : 'Search issues, projects, documents, POs, tracking, people'
                  }
                />
              </div>
              {searching && <Spinner className="mr-4 size-4 text-muted-foreground" />}
            </div>
            <CommandList className="max-h-[min(460px,65dvh)] px-1 pb-1">
              {page === 'punch-project' ? (
                <>
                  <CommandEmpty>No project matches that.</CommandEmpty>
                  <CommandGroup heading="Start punch walk on">
                    {pickedProjects.map((p) => (
                      <CommandItem
                        key={p.id}
                        value={`project:${p.id}`}
                        onSelect={() => go(`/projects/${projectRefOf(p.id)}/punch/walk`)}
                        className="gap-3 rounded-xl"
                      >
                        <Row icon={FolderKanban}>
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
                            <span className="truncate font-medium">{p.name}</span>
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{p.client.name}</div>
                        </Row>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              ) : (
                <>
                  {!searching && (
                    <CommandEmpty>
                      <Search className="mx-auto mb-2 size-5 text-muted-foreground" />
                      No matches for "{query.trim()}". Try an issue number like T-0012, a PO number or a name.
                    </CommandEmpty>
                  )}
                  {actionsFirst ? [actionsBlock, resultsBlock, navBlock] : [resultsBlock, actionsBlock, navBlock]}
                </>
              )}
            </CommandList>
            <div className="hidden items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground sm:flex">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> to move
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Enter</Kbd> to open
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Esc</Kbd> to close
              </span>
              <span className={cn('ml-auto', !search.data && 'hidden')}>
                {q && search.data ? `${search.data.total} ${search.data.total === 1 ? 'match' : 'matches'}` : ''}
              </span>
            </div>
          </Command>
        </DialogContent>
      </Dialog>
      <NewIssueDialog open={newIssueOpen} onOpenChange={setNewIssueOpen} projectId={currentProjectId} />
    </>
  )
}
