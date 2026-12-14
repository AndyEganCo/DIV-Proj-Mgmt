import { Check, ChevronDown } from 'lucide-react'
import * as React from 'react'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { matchOptions } from './search-select-match'

/**
 * A dropdown you can type into. It takes the same shape as a native <select>, so a picker reads
 * the same in code: <SearchSelect value onChange> with <SearchSelectOption value> children, and
 * <SearchSelectGroup label> for headed groups. onChange gets an event like object
 * ({ target: { value, name } }) so `e.target.value` keeps working; onValueChange gets the value.
 *
 * Long lists (more than SEARCH_FROM options) show a search box that filters on every word typed,
 * across the option text and any `keywords` (client, PM ...). Only the first RENDER_LIMIT matches
 * render, so a picker over 1,100 projects stays quick on a phone.
 */

export const SEARCH_FROM = 8
const RENDER_LIMIT = 100

interface OptionProps {
  value: string | number
  disabled?: boolean
  /** Extra words that should find this option */
  keywords?: string
  /** Small gray text under the label in the list, for example the client */
  hint?: React.ReactNode
  children?: React.ReactNode
}

/** One choice. Renders nothing itself: SearchSelect reads its props. */
export function SearchSelectOption(props: OptionProps): React.ReactNode {
  void props
  return null
}

/** A headed group of options. */
export function SearchSelectGroup(props: { label: string; children?: React.ReactNode }): React.ReactNode {
  void props
  return null
}

interface Option {
  value: string
  label: React.ReactNode
  text: string
  keywords?: string
  hint?: React.ReactNode
  disabled?: boolean
  group?: string
}

function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function collect(children: React.ReactNode, group: string | undefined, out: Option[]) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return
    if (child.type === React.Fragment) {
      collect((child.props as { children?: React.ReactNode }).children, group, out)
    } else if (child.type === SearchSelectGroup || child.type === 'optgroup') {
      const p = child.props as { label: string; children?: React.ReactNode }
      collect(p.children, p.label, out)
    } else if (child.type === SearchSelectOption || child.type === 'option') {
      const p = child.props as OptionProps
      out.push({
        value: String(p.value),
        label: p.children,
        text: textOf(p.children).replace(/\s+/g, ' ').trim(),
        keywords: p.keywords,
        hint: p.hint,
        disabled: p.disabled,
        group,
      })
    }
  })
}

export interface SearchSelectProps {
  id?: string
  name?: string
  value?: string | number | null
  onChange?: (e: { target: { value: string; name?: string }; currentTarget: { value: string; name?: string } }) => void
  onValueChange?: (value: string) => void
  children?: React.ReactNode
  disabled?: boolean
  required?: boolean
  size?: 'sm' | 'default'
  className?: string
  /** Shown when the value matches no option */
  placeholder?: string
  searchPlaceholder?: string
  /** Force the search box on or off. By default it shows for more than SEARCH_FROM options. */
  searchable?: boolean
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  title?: string
  /**
   * Your own element to open the list, in place of the select box. Click to edit text in a
   * detail view uses it so the value stays where it was and the list opens right there.
   */
  trigger?: React.ReactElement
}

export function SearchSelect({
  id,
  name,
  value,
  onChange,
  onValueChange,
  children,
  disabled,
  size = 'default',
  className,
  placeholder = 'Select',
  searchPlaceholder = 'Type to search',
  searchable,
  title,
  trigger,
  ...aria
}: SearchSelectProps) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const options = React.useMemo(() => {
    const out: Option[] = []
    collect(children, undefined, out)
    return out
  }, [children])
  const current = String(value ?? '')
  const selected = options.find((o) => o.value === current)
  const showSearch = searchable ?? options.length > SEARCH_FROM
  const matches = React.useMemo(() => (showSearch ? matchOptions(options, query) : options), [options, query, showSearch])
  const shown = matches.slice(0, RENDER_LIMIT)
  // Groups keep their order of first appearance, and only show headings while not searching
  const grouped = !query && options.some((o) => o.group)

  const choose = (v: string) => {
    setOpen(false)
    setQuery('')
    if (v === current) return
    const target = { value: v, name }
    onChange?.({ target, currentTarget: target })
    onValueChange?.(v)
  }

  const openWith = (seed: string) => {
    setQuery(seed)
    setOpen(true)
  }

  const item = (o: Option) => (
    <CommandItem
      key={o.value}
      value={`opt:${o.value}`}
      disabled={o.disabled}
      onSelect={() => choose(o.value)}
      data-option-value={o.value}
      className="items-start py-2"
    >
      <Check className={cn('mt-0.5 size-4', o.value === current ? 'text-div-blue-deep opacity-100 dark:text-div-blue' : 'opacity-0')} />
      <span className="min-w-0 flex-1">
        <span className="block break-words">{o.label}</span>
        {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
      </span>
    </CommandItem>
  )

  let list: React.ReactNode
  if (grouped) {
    const groups: { label: string | undefined; items: Option[] }[] = []
    for (const o of shown) {
      const g = groups.find((x) => x.label === o.group)
      if (g) g.items.push(o)
      else groups.push({ label: o.group, items: [o] })
    }
    list = groups.map((g) => (
      <CommandGroup key={g.label ?? ''} heading={g.label}>
        {g.items.map(item)}
      </CommandGroup>
    ))
  } else {
    list = <CommandGroup>{shown.map(item)}</CommandGroup>
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setQuery('')
      }}
      modal
    >
      <PopoverTrigger asChild disabled={disabled}>
        {trigger ?? (
          <button
            type="button"
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            data-slot="search-select"
            data-size={size}
            data-value={current}
            // Mirrors a native select, so form code and tests can read the picked value
            value={current}
            title={title}
            disabled={disabled}
            {...aria}
            onKeyDown={(e) => {
              // Typing on the closed picker opens it with that letter in the search box
              if (showSearch && !open && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== ' ') {
                e.preventDefault()
                openWith(e.key)
              } else if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                setOpen(true)
              }
            }}
            className={cn(
              'flex h-9 w-fit min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[size=sm]:h-8 data-[size=sm]:py-1 dark:bg-input/30 dark:hover:bg-input/50',
              'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
              'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
              className,
            )}
          >
            <span className={cn('min-w-0 flex-1 truncate', !selected && 'text-muted-foreground')}>{selected ? selected.text || selected.label : placeholder}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground opacity-50" aria-hidden />
          </button>
        )}
      </PopoverTrigger>
      {name && <input type="hidden" name={name} value={current} />}
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) max-w-[calc(100vw-1rem)] min-w-64 p-0"
        onOpenAutoFocus={(e) => {
          // Without a search box, focus the list so arrow keys work at once
          if (!showSearch) {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[cmdk-root]')?.focus()
          }
        }}
      >
        <Command shouldFilter={false} loop tabIndex={-1} defaultValue={selected ? `opt:${selected.value}` : undefined} className="outline-none">
          {showSearch && <CommandInput placeholder={searchPlaceholder} value={query} onValueChange={setQuery} aria-label={searchPlaceholder} />}
          <CommandList className="max-h-[min(20rem,50vh)]">
            <CommandEmpty>No match for "{query}"</CommandEmpty>
            {list}
            {matches.length > RENDER_LIMIT && (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                Showing {RENDER_LIMIT} of {matches.length}. Keep typing to narrow it down.
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
