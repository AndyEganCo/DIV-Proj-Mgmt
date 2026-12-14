import { Redo2, Undo2 } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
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

function HistoryButton({ label, fallback, keys, disabled, onClick, children }: {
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
        <span className="inline-flex">
          <Button type="button" variant="ghost" size="icon" className="rounded-md" aria-label={label ?? fallback} disabled={disabled} onClick={onClick}>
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
 * every Team schedule tab. Hover says what will be undone.
 */
export function UndoButtons() {
  const h = useUndoHistory()
  useUndoShortcuts()
  const mod = isMac() ? 'Cmd' : 'Ctrl'
  return (
    <div role="group" aria-label="Undo and redo" className="inline-flex items-center rounded-lg border bg-card p-0.5">
      <HistoryButton label={h.undoLabel} fallback="Nothing to undo" keys={`${mod}+Z`} disabled={!h.canUndo} onClick={() => void undoLast()}>
        <Undo2 />
      </HistoryButton>
      <HistoryButton label={h.redoLabel} fallback="Nothing to redo" keys={`Shift+${mod}+Z`} disabled={!h.canRedo} onClick={() => void redoLast()}>
        <Redo2 />
      </HistoryButton>
    </div>
  )
}
