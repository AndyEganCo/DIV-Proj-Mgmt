import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'
import { scrollAtTrackX, scrollThumb } from '../layout'
import { TimelineScrollbar } from '../TimelineScrollbar'

describe('timeline scroll bar math', () => {
  it('sizes and places the thumb as a share of the board', () => {
    expect(scrollThumb(0, 500, 2000)).toEqual({ left: 0, width: 0.25 })
    expect(scrollThumb(1000, 500, 2000)).toEqual({ left: 0.5, width: 0.25 })
    // Never past the end
    expect(scrollThumb(5000, 500, 2000).left).toBe(0.75)
  })

  it('fills the track when the whole board fits', () => {
    expect(scrollThumb(0, 2000, 1500)).toEqual({ left: 0, width: 1 })
    expect(scrollThumb(0, 0, 1500)).toEqual({ left: 0, width: 1 })
  })

  it('turns a spot on the track into a board scroll, clamped to the board', () => {
    expect(scrollAtTrackX(100, 400, 500, 2000)).toBe(500)
    expect(scrollAtTrackX(-30, 400, 500, 2000)).toBe(0)
    expect(scrollAtTrackX(390, 400, 500, 2000)).toBe(1500)
    expect(scrollAtTrackX(10, 0, 500, 2000)).toBe(0)
  })
})

function Harness() {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div>
      <div ref={ref} data-testid="scroller" />
      <TimelineScrollbar scrollerRef={ref} start="2026-12-01" days={90} dayPx={30} today="2026-12-15" />
    </div>
  )
}

describe('TimelineScrollbar', () => {
  it('shows month marks and today on the track', () => {
    render(<Harness />)
    const bar = screen.getByRole('scrollbar', { name: 'Scroll the schedule' })
    expect(bar).toBeInTheDocument()
    expect(parseFloat(screen.getByTestId('scrollbar-today').style.left)).toBeCloseTo((14.5 / 90) * 100, 3)
  })

  it('moves the board with the keyboard', async () => {
    render(<Harness />)
    const scroller = screen.getByTestId('scroller')
    fireEvent.keyDown(screen.getByRole('scrollbar'), { key: 'End' })
    // jsdom has no layout: the view is 0 wide, so End is the last px of the board
    await waitFor(() => expect(scroller.scrollLeft).toBe(90 * 30))
  })
})
