import { addDays, eachMonthOfInterval, format, parseISO } from 'date-fns'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import type { ISODate } from '@/data/types'
import { isBeta } from '@/lib/edition'
import { cn } from '@/lib/utils'
import { glide } from './glide'
import { dayOffset, scrollAtTrackX, scrollThumb, viewWidthOf } from './layout'

/**
 * A slim scroll bar pinned to the bottom of the screen under the timeline, so it
 * is always in reach on a tall board. The track is the whole board in small:
 * month marks, today in blue, and a thumb for the part on screen. Drag the thumb,
 * or click anywhere on the track to glide there.
 */
export function TimelineScrollbar({
  scrollerRef,
  start,
  days,
  dayPx,
  today,
}: {
  scrollerRef: RefObject<HTMLDivElement | null>
  start: ISODate
  days: number
  dayPx: number
  today: ISODate
}) {
  const total = days * dayPx
  const trackRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, view: 0 })
  const [trackWidth, setTrackWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ grab: number; id: number } | null>(null)
  const stopGlide = useRef<() => void>(() => {})

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let frame = 0
    const read = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPos({ left: el.scrollLeft, view: viewWidthOf(el) }))
    }
    read()
    el.addEventListener('scroll', read, { passive: true })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    resize?.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('scroll', read)
      resize?.disconnect()
    }
    // A zoom changes the board width, so read again
  }, [scrollerRef, total])

  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const measure = () => setTrackWidth(track.clientWidth)
    measure()
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resize?.observe(track)
    return () => resize?.disconnect()
  }, [])

  const months = useMemo(() => {
    if (days <= 0) return []
    const first = parseISO(start)
    return eachMonthOfInterval({ start: first, end: addDays(first, days - 1) })
      .map((m) => ({ date: m, day: dayOffset(start, format(m, 'yyyy-MM-dd') as ISODate) }))
      .filter((m) => m.day >= 0)
      .map((m, i, all) => {
        const nextDay = all[i + 1]?.day ?? days
        return { ...m, frac: m.day / days, span: (nextDay - m.day) / days }
      })
  }, [start, days])

  const todayDay = dayOffset(start, today)
  const showToday = todayDay >= 0 && todayDay < days
  const thumb = scrollThumb(pos.left, pos.view, total)
  const scrollable = thumb.width < 1

  const rangeLabel = useMemo(() => {
    if (!pos.view || dayPx <= 0) return ''
    const from = Math.max(0, Math.floor(pos.left / dayPx))
    const to = Math.min(days - 1, Math.max(from, Math.ceil((pos.left + pos.view) / dayPx) - 1))
    const a = addDays(parseISO(start), from)
    const b = addDays(parseISO(start), to)
    const sameYear = a.getFullYear() === b.getFullYear()
    return `${format(a, sameYear ? 'MMM d' : 'MMM d, yyyy')} to ${format(b, 'MMM d, yyyy')}`
  }, [pos, dayPx, days, start])

  const scrollTo = (left: number, smooth: boolean) => {
    const el = scrollerRef.current
    if (!el) return
    stopGlide.current()
    if (smooth) stopGlide.current = glide(el, left)
    else el.scrollLeft = left
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current
    if (!track || !scrollable || e.button !== 0) return
    e.preventDefault()
    const rect = track.getBoundingClientRect()
    const x = e.clientX - rect.left
    const thumbLeft = thumb.left * rect.width
    const thumbWidth = Math.max(thumb.width * rect.width, 24)
    const onThumb = x >= thumbLeft && x <= thumbLeft + thumbWidth
    // On the thumb, keep the spot that was grabbed under the pointer. On the track, glide so it centers there.
    const grab = onThumb ? x - thumbLeft : thumbWidth / 2
    if (!onThumb) scrollTo(scrollAtTrackX(x - grab, rect.width, pos.view, total), true)
    drag.current = { grab, id: e.pointerId }
    track.setPointerCapture?.(e.pointerId)
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current
    if (!track || !drag.current || drag.current.id !== e.pointerId) return
    const rect = track.getBoundingClientRect()
    scrollTo(scrollAtTrackX(e.clientX - rect.left - drag.current.grab, rect.width, pos.view, total), false)
  }
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return
    drag.current = null
    setDragging(false)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const max = Math.max(0, total - pos.view)
    const step = { ArrowLeft: -7 * dayPx, ArrowRight: 7 * dayPx, PageUp: -pos.view, PageDown: pos.view }[e.key]
    let to: number | undefined
    if (step !== undefined) to = pos.left + step
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = max
    if (to === undefined) return
    e.preventDefault()
    scrollTo(Math.min(max, Math.max(0, to)), true)
  }

  return (
    <div
      data-testid="timeline-scrollbar"
      className={cn(
        'sticky bottom-0 z-20 flex items-center rounded-b-xl border-t bg-card print:hidden',
        // The demo's phone tab bar covers the bottom of the screen, so sit just above it
        isBeta() ? 'pb-[env(safe-area-inset-bottom)]' : 'max-md:bottom-[calc(57px+env(safe-area-inset-bottom))]',
      )}
    >
      <div className="hidden w-(--name-w) shrink-0 truncate px-3 text-xs text-muted-foreground tabular-nums sm:block" aria-live="off">
        {rangeLabel}
      </div>
      <div className="min-w-0 flex-1 px-2 py-1.5 sm:pl-0">
        <div
          ref={trackRef}
          role="scrollbar"
          aria-orientation="horizontal"
          aria-label="Scroll the schedule"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scrollable ? (thumb.left / (1 - thumb.width)) * 100 : 0)}
          aria-valuetext={rangeLabel || undefined}
          tabIndex={scrollable ? 0 : -1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
          className={cn(
            'relative h-5 touch-none overflow-hidden rounded-md bg-muted outline-none select-none focus-visible:ring-2 focus-visible:ring-div-blue',
            scrollable ? 'cursor-pointer' : 'opacity-60',
          )}
        >
          {months.map((m) => (
            <div key={m.day} aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: `${m.frac * 100}%`, width: `${m.span * 100}%` }}>
              {m.day > 0 && <div className="absolute inset-y-0 left-0 w-px bg-foreground/15" />}
              {m.span * trackWidth >= 26 && (
                <span className="absolute top-1/2 left-1.5 -translate-y-1/2 text-[10px] leading-none font-medium whitespace-nowrap text-muted-foreground">
                  {format(m.date, m.span * trackWidth >= 70 && m.date.getMonth() === 0 ? 'MMM yyyy' : 'MMM')}
                </span>
              )}
            </div>
          ))}
          {showToday && (
            <div
              aria-hidden
              data-testid="scrollbar-today"
              className="pointer-events-none absolute inset-y-0 z-[1] w-0.5 -translate-x-1/2 bg-div-blue"
              style={{ left: `${((todayDay + 0.5) / days) * 100}%` }}
            />
          )}
          {scrollable && (
            <div
              aria-hidden
              data-testid="scrollbar-thumb"
              className={cn(
                'absolute inset-y-0 z-[2] min-w-6 rounded-md border-2 border-div-blue bg-div-blue/15 transition-colors hover:bg-div-blue/25',
                dragging ? 'cursor-grabbing bg-div-blue/25' : 'cursor-grab',
              )}
              style={{ left: `min(${thumb.left * 100}%, calc(100% - max(${thumb.width * 100}%, 1.5rem)))`, width: `${thumb.width * 100}%` }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
