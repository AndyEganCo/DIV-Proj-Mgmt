import { Columns3, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { ISSUE_PRIORITIES, ISSUE_STATUSES } from '@/data/types'
import { cn } from '@/lib/utils'
import { ISSUE_COLUMNS } from './columns'
import type { IssueQuery, OpenState, SortKey } from './query'

type Option = { value: string; label: string }

export interface FilterOptions {
  assignee: Option[]
  system: Option[]
  area: Option[]
  project: Option[]
}

interface Props {
  query: IssueQuery
  options: FilterOptions
  showProject: boolean
  onChange: (patch: Partial<IssueQuery>) => void
  visibleColumns: SortKey[]
  onToggleColumn: (id: SortKey) => void
  onResetColumns: () => void
  /** The column picker only applies to the list */
  hideColumns?: boolean
}

const STATES: { value: OpenState; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
]

export function IssueFilterBar({ query, options, showProject, onChange, visibleColumns, onToggleColumn, onResetColumns, hideColumns }: Props) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <SearchBox value={query.search} onChange={(search) => onChange({ search })} />
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 lg:pb-0">
        <OpenToggle value={query.state} onChange={(state) => onChange({ state })} />
        {showProject && (
          <MultiFilter label="Project" options={options.project} selected={query.project} onChange={(project) => onChange({ project })} />
        )}
        <MultiFilter
          label="Status"
          options={ISSUE_STATUSES.map((s) => ({ value: s, label: s }))}
          selected={query.status}
          onChange={(status) => onChange({ status: status as IssueQuery['status'] })}
        />
        <MultiFilter
          label="Priority"
          options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: p }))}
          selected={query.priority}
          onChange={(priority) => onChange({ priority: priority as IssueQuery['priority'] })}
        />
        <MultiFilter label="Assignee" options={options.assignee} selected={query.assignee} onChange={(assignee) => onChange({ assignee })} />
        <MultiFilter label="System" options={options.system} selected={query.system} onChange={(system) => onChange({ system })} />
        <MultiFilter label="Activity area" options={options.area} selected={query.area} onChange={(area) => onChange({ area })} />
        {!hideColumns && <ColumnPicker visible={visibleColumns} onToggle={onToggleColumn} onReset={onResetColumns} />}
      </div>
    </div>
  )
}

/** Search writes to the URL after a short pause so typing stays smooth. */
function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  // Follow the URL when it changes from outside, for example a saved view or clear filters
  const [synced, setSynced] = useState(value)
  if (value !== synced) {
    setSynced(value)
    setText(value)
  }
  useEffect(() => {
    if (text === value) return
    const t = setTimeout(() => onChange(text), 250)
    return () => clearTimeout(t)
  }, [text, value, onChange])
  return (
    <div className="relative lg:w-72 lg:shrink-0">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        aria-label="Search issues"
        placeholder="Search title, number, next step"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="h-9 rounded-full pl-10"
      />
    </div>
  )
}

function OpenToggle({ value, onChange }: { value: OpenState; onChange: (v: OpenState) => void }) {
  return (
    <div role="radiogroup" aria-label="Open or closed" className="flex shrink-0 rounded-full border bg-muted/50 p-0.5">
      {STATES.map((s) => (
        <button
          key={s.value}
          type="button"
          role="radio"
          aria-checked={value === s.value}
          onClick={() => onChange(s.value)}
          className={cn(
            'rounded-full px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            value === s.value && 'bg-background text-foreground shadow-sm',
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

function MultiFilter({ label, options, selected, onChange }: { label: string; options: Option[]; selected: string[]; onChange: (v: string[]) => void }) {
  const active = selected.length > 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn('shrink-0', active && 'border-div-blue bg-div-blue/10 text-div-blue-deep hover:bg-div-blue/15 dark:text-div-blue')}
        >
          {label}
          {active && <span className="rounded-full bg-div-blue px-1.5 text-[11px] leading-4 font-bold text-div-navy">{selected.length}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-60 overflow-y-auto">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {options.length === 0 && <div className="px-2 py-1.5 text-sm text-muted-foreground">Nothing to filter yet</div>}
        {options.map((o) => (
          <DropdownMenuCheckboxItem
            key={o.value}
            checked={selected.includes(o.value)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onChange(on ? [...selected, o.value] : selected.filter((v) => v !== o.value))}
          >
            {o.label}
          </DropdownMenuCheckboxItem>
        ))}
        {active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange([])}>
              <X /> Clear {label.toLowerCase()}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ColumnPicker({ visible, onToggle, onReset }: { visible: SortKey[]; onToggle: (id: SortKey) => void; onReset: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="hidden shrink-0 md:inline-flex">
          <Columns3 /> Columns
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Show columns</DropdownMenuLabel>
        {ISSUE_COLUMNS.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            disabled={c.locked}
            checked={c.locked || visible.includes(c.id)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => onToggle(c.id)}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onReset}>Reset to default</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
