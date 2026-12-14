import { Redo2, Undo2 } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { redoLast, undoLast, useUndoHistory } from './undoHistory'

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** Typing in a field keeps the browser's own undo for its text */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable="true"]')
}

/**
 * Ctrl or Cmd Z undoes the latest schedule edit. Shift with it, or Ctrl Y,
 * redoes. Left alone while someone types in a field.
 */
export function useUndoShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || !(e.metaKey || e.ctrlKey) || typingIn(e.target)) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        void undoLast()
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey && !isMac())) {
        e.preventDefault()
        void redoLast()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function HistoryButton({ label, fallback, keys, disabled, onClick, children, className }: {
  className?: string
  label: string | null
  fallback: string
  keys: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* The span keeps the hint on a disabled button */}
        <span className={cn('inline-flex', className)}>
          <Button type="button" variant="ghost" size="icon" className="size-8 rounded-md sm:size-9" aria-label={label ?? fallback} disabled={disabled} onClick={onClick}>
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {label ?? fallback} <span className="opacity-70">({keys})</span>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * Undo and redo for every schedule edit this session, pinned at the top of
 * every Team schedule tab. Hover says what will be undone. Phones show Undo
 * only, to keep the title row on one line; redo is on the Undone toast.
 */
export function UndoButtons() {
  const h = useUndoHistory()
  useUndoShortcuts()
  const mod = isMac() ? 'Cmd' : 'Ctrl'
  return (
    <div role="group" aria-label="Undo and redo" className="inline-flex shrink-0 items-center rounded-lg sm:border sm:bg-card sm:p-0.5">
      <HistoryButton label={h.undoLabel} fallback="Nothing to undo" keys={`${mod}+Z`} disabled={!h.canUndo} onClick={() => void undoLast()}>
        <Undo2 />
      </HistoryButton>
      <HistoryButton className="max-sm:hidden" label={h.redoLabel} fallback="Nothing to redo" keys={`Shift+${mod}+Z`} disabled={!h.canRedo} onClick={() => void redoLast()}>
        <Redo2 />
      </HistoryButton>
    </div>
  )
}
