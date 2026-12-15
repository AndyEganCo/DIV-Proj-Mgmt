import { addDays, parseISO } from 'date-fns'
import { ClipboardPaste, Copy, CopyPlus, ExternalLink, Plus, Scissors, SquarePlus } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { splitRanges, type ScheduleBoard, type ScheduledAssignment } from '@/data/api'
import type { ISODate } from '@/data/types'
import { formatDate, isoDate } from '@/lib/dates'
import type { BookingCopy, useBoardEdits } from './hooks'

/**
 * Right click on the team schedule, and the keyboard shortcuts that go with
 * it: split a task, insert a task in the middle of someone's work, copy,
 * paste and duplicate. Managers only; the api checks rights again.
 */

// ---------- The copied booking, shared by the menu, shortcuts and the new task sheet ----------

export type CopiedBooking = BookingCopy & { id: string; userId: string }

let copied: CopiedBooking | null = null
const listeners = new Set<() => void>()

export function setCopiedBooking(a: CopiedBooking | null) {
  copied = a && {
    id: a.id,
    userId: a.userId,
    projectId: a.projectId,
    workType: a.workType,
    title: a.title,
    allocation: a.allocation,
    onSite: a.onSite,
    notes: a.notes,
    start: a.start,
    end: a.end,
  }
  listeners.forEach((l) => l())
}

export function useCopiedBooking() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => copied,
  )
}

// ---------- Where the pointer is ----------

export interface BoardSpot {
  userId: string
  day: ISODate
  /** The bar under the pointer, if any */
  itemId?: string
}

/** The person, day and bar under a point on the timeline, from the data attributes Timeline puts on rows and bars */
export function spotAt(target: Element | null, clientX: number): BoardSpot | null {
  const track = target?.closest<HTMLElement>('[data-track-start]')
  if (!track) return null
  const { userId, trackStart, dayPx } = track.dataset
  const px = Number(dayPx)
  if (!userId || !trackStart || !px) return null
  const index = Math.floor((clientX - track.getBoundingClientRect().left) / px)
  if (index < 0) return null
  const itemId = target?.closest<HTMLElement>('[data-item-id]')?.dataset.itemId
  return { userId, day: isoDate(addDays(parseISO(trackStart), index)), itemId }
}

const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
const KEY = IS_MAC ? 'Cmd' : 'Ctrl'

function typingIn(el: EventTarget | null) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName))
}

export function BoardMenu({
  board,
  manager,
  canEdit,
  edits,
  openId,
  onOpen,
  onNew,
  onInsert,
}: {
  board: ScheduleBoard | undefined
  /** Managers get the menu and shortcuts. Everyone else keeps the browser's own menu. */
  manager: boolean
  canEdit: (userId: string) => boolean
  edits: ReturnType<typeof useBoardEdits>
  /** The booking open on screen, for copy and duplicate shortcuts */
  openId: string | null
  onOpen: (id: string) => void
  onNew: (userId: string, day: ISODate) => void
  /** Open the new task sheet set to go in at this day, splitting this booking */
  onInsert: (userId: string, day: ISODate, split: ScheduledAssignment | null) => void
}) {
  const [menu, setMenu] = useState<(BoardSpot & { x: number; y: number }) | null>(null)
  const clip = useCopiedBooking()
  const pointer = useRef<{ target: Element | null; x: number } | null>(null)

  // Live values for the document listeners, so they are added once
  const live = useRef({ board, manager, canEdit, edits, openId })
  useEffect(() => {
    live.current = { board, manager, canEdit, edits, openId }
  })

  useEffect(() => {
    const find = (id: string | undefined) => (id ? live.current.board?.assignments.find((a) => a.id === id) : undefined)

    const copy = (a: ScheduledAssignment) => {
      setCopiedBooking(a)
      toast('Copied', { description: `${a.title}. Point at a day and press ${KEY}+V, or right click and pick Paste here.` })
    }

    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || !live.current.manager) return
      const spot = spotAt(e.target as Element, e.clientX)
      if (!spot || (!spot.itemId && !live.current.canEdit(spot.userId))) return
      e.preventDefault()
      setMenu({ ...spot, x: e.clientX, y: e.clientY })
    }

    const onPointerMove = (e: PointerEvent) => {
      pointer.current = { target: e.target as Element, x: e.clientX }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const { manager, canEdit, edits, openId } = live.current
      if (!manager || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || typingIn(e.target)) return
      const key = e.key.toLowerCase()
      if (key !== 'c' && key !== 'v' && key !== 'd') return
      const hovered = pointer.current && pointer.current.target?.isConnected ? spotAt(pointer.current.target, pointer.current.x) : null
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-item-id]')?.dataset.itemId
      const booking = find(focused) ?? find(hovered?.itemId) ?? find(openId ?? undefined)

      if (key === 'c') {
        // Leave text copying alone
        if (!booking || window.getSelection()?.toString()) return
        e.preventDefault()
        copy(booking)
      } else if (key === 'd') {
        if (!booking || !canEdit(booking.userId)) return
        e.preventDefault()
        edits.duplicate(booking).catch(() => undefined)
      } else if (key === 'v') {
        if (!copied) return
        e.preventDefault()
        if (!hovered) {
          toast('Point at a day on someone\'s row, then paste')
          return
        }
        if (!canEdit(hovered.userId)) {
          toast.error('You can only paste onto people whose schedule you manage')
          return
        }
        edits.pasteAt(copied, hovered.userId, hovered.day).catch(() => undefined)
      }
    }

    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const a = menu?.itemId ? board?.assignments.find((x) => x.id === menu.itemId) : undefined
  const person = menu ? board?.people.find((p) => p.id === menu.userId) : undefined
  const editable = !!menu && canEdit(menu.userId)
  const canSplit = !!a && editable && !!splitRanges(a, menu!.day)
  const day = menu ? formatDate(menu.day, 'EEE MMM d') : ''
  const close = () => setMenu(null)

  return (
    <DropdownMenu open={!!menu} onOpenChange={(o) => !o && close()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60" aria-label="Schedule actions">
        <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
          {a ? a.title : person?.name}, {day}
        </DropdownMenuLabel>
        {editable && a && (
          <DropdownMenuItem disabled={!canSplit} onSelect={() => edits.split(a, menu!.day).catch(() => undefined)}>
            <Scissors /> Split here
          </DropdownMenuItem>
        )}
        {editable && (
          <DropdownMenuItem onSelect={() => onInsert(menu!.userId, menu!.day, a ?? null)}>
            <SquarePlus /> Insert booking here
          </DropdownMenuItem>
        )}
        {editable && !a && (
          <DropdownMenuItem onSelect={() => onNew(menu!.userId, menu!.day)}>
            <Plus /> New booking here
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {a && (
          <DropdownMenuItem
            onSelect={() => {
              setCopiedBooking(a)
              toast('Copied', { description: `${a.title}. Right click a day and pick Paste here, or press ${KEY}+V.` })
            }}
          >
            <Copy /> Copy <DropdownMenuShortcut>{KEY}+C</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {editable && clip && (
          <DropdownMenuItem onSelect={() => edits.pasteAt(clip, menu!.userId, menu!.day).catch(() => undefined)}>
            <ClipboardPaste /> <span className="truncate">Paste here</span> <DropdownMenuShortcut>{KEY}+V</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {a && canEdit(a.userId) && (
          <DropdownMenuItem onSelect={() => edits.duplicate(a).catch(() => undefined)}>
            <CopyPlus /> Duplicate after <DropdownMenuShortcut>{KEY}+D</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {a && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onOpen(a.id)}>
              <ExternalLink /> Open booking
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
