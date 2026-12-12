import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { CommandPalette, shortcutLabel } from './CommandPalette'

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

/**
 * Top bar search box. Opens the command palette on click, Cmd K or Ctrl K,
 * or "/" when focus is not in a text field.
 */
export function GlobalSearch({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          'flex size-9 items-center justify-center gap-2 rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          'sm:h-9 sm:w-64 sm:justify-start sm:border sm:bg-muted/40 sm:pr-1.5 sm:pl-3.5 lg:w-80',
          className,
        )}
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 truncate text-left text-sm sm:inline">Search projects, issues, POs</span>
        <Kbd className="hidden rounded-full px-2 sm:inline-flex">{shortcutLabel()}</Kbd>
      </button>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  )
}
