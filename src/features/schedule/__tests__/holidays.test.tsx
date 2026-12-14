import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { holidayLabelFit, holidayPattern, holidayTheme, labelSlot, shortHolidayName } from '../holidayTheme'
import { OffBlocks } from '../OffBlocks'
import type { TimelineOff } from '../Timeline'

describe('holiday themes', () => {
  it('gives festive holidays their own look and leaves the rest plain', () => {
    expect(holidayTheme('Christmas Day').key).toBe('christmas')
    expect(holidayTheme('Christmas Eve').key).toBe('christmas')
    expect(holidayTheme("New Year's Day").key).toBe('newYear')
    expect(holidayTheme('New Year').key).toBe('newYear')
    expect(holidayTheme('Day after Thanksgiving').key).toBe('thanksgiving')
    expect(holidayTheme('Independence Day').key).toBe('independence')
    expect(holidayTheme('Republic Day').key).toBe('independence')
    expect(holidayTheme('Diwali').key).toBe('diwali')
    expect(holidayTheme('Holi').key).toBe('holi')
    for (const plain of ['Labor Day', 'Memorial Day', 'Gandhi Jayanti', 'Holiday party prep']) {
      const t = holidayTheme(plain)
      expect(t.key).toBe('plain')
      expect(t.festive).toBe(false)
      expect(holidayPattern(t)).toBeUndefined()
    }
    expect(holidayPattern(holidayTheme('Christmas Day'))).toContain('var(--holiday-winter)')
  })

  it('puts a time off label in the first gap a holiday leaves free', () => {
    // PTO across 10 days at 30px, Christmas on days 3 and 4, New Year on day 9
    const block = { left: 0, width: 300 }
    const covers = [
      { left: 90, width: 60 },
      { left: 270, width: 30 },
    ]
    expect(labelSlot(block, covers)).toEqual({ left: 0, width: 90 })
    // Holiday at the very start: the label moves after it
    expect(labelSlot(block, [{ left: 0, width: 60 }])).toEqual({ left: 60, width: 240 })
    // No gap wide enough: the widest one
    expect(labelSlot({ left: 0, width: 100 }, [{ left: 20, width: 30 }, { left: 80, width: 20 }], 44)).toEqual({ left: 50, width: 30 })
    // Fully covered
    expect(labelSlot({ left: 30, width: 30 }, [{ left: 0, width: 90 }])).toEqual({ left: 0, width: 0 })
    // Block offset on the track
    expect(labelSlot({ left: 100, width: 100 }, [{ left: 100, width: 30 }])).toEqual({ left: 30, width: 70 })
  })
})

describe('holiday labels', () => {
  it('shortens names and drops the icon before giving up on the text', () => {
    expect(shortHolidayName("New Year's Day")).toBe('New Year')
    expect(shortHolidayName('Christmas Day')).toBe('Christmas')
    expect(shortHolidayName('Diwali')).toBe('Diwali')
    expect(holidayLabelFit('Christmas Day', 200, 10)).toMatchObject({ text: 'Christmas Day', icon: true, iconOnly: false })
    expect(holidayLabelFit('Christmas Day', 70, 10)).toMatchObject({ text: 'Christmas Day', icon: true, iconOnly: false })
    expect(holidayLabelFit('Christmas Day', 49, 10)).toMatchObject({ text: 'Christmas Day', icon: false, iconOnly: false })
    // Two lines: the full name will not fit with its icon, the short one does
    expect(holidayLabelFit("New Year's Day", 50, 10, 2)).toMatchObject({ text: 'New Year', icon: true, iconOnly: false })
    expect(holidayLabelFit("New Year's Day", 50, 10, 3)).toMatchObject({ text: "New Year's Day", icon: true, iconOnly: false })
    // Steps the type down before falling back to the icon
    expect(holidayLabelFit('Christmas Day', 49, 12)).toMatchObject({ text: 'Christmas Day', icon: false, fontSize: 10 })
    expect(holidayLabelFit('Christmas Day', 20, 10).iconOnly).toBe(true)
  })
})

describe('time off blocks', () => {
  const off: TimelineOff[] = [
    { id: 'pto-1', type: 'PTO', label: 'Adrian - PTO', start: '2026-12-21', end: '2026-12-31' },
    {
      id: 'h-US-2026-12:u1',
      type: 'Holiday',
      label: 'Christmas Day',
      start: '2026-12-25',
      end: '2026-12-25',
      holiday: { set: 'US', people: ['Adrian Cole', 'Bea Lin'] },
    },
    { id: 'h-US-2026-13:u1', type: 'Holiday', label: 'Labor Day', start: '2026-12-29', end: '2026-12-29', holiday: { set: 'US', people: ['Adrian Cole'] } },
  ]

  it('draws holidays on top of PTO with full labels and shows details on click', async () => {
    const user = userEvent.setup()
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={off} start="2026-12-21" days={21} dayPx={80} textPx={12} height={36} />
      </div>,
    )
    const pto = screen.getByTestId('off-block')
    expect(pto).toHaveTextContent('Adrian - PTO')
    expect(pto).toHaveAttribute('title', 'Adrian - PTO, Dec 21 to Dec 31')
    const holidays = screen.getAllByTestId('holiday-block')
    expect(holidays.map((h) => h.dataset.theme)).toEqual(['christmas', 'plain'])
    expect(holidays[0]).toHaveTextContent('Christmas Day')
    expect(holidays[0]).toHaveAttribute('title', 'Christmas Day, Dec 25')
    // The PTO label sits in the days before Christmas, not under it
    const label = within(pto).getByText('Adrian - PTO')
    expect(label.style.left).toBe('0px')
    expect(label.style.width).toBe("320px")

    await user.click(holidays[0])
    const details = await screen.findByRole('dialog')
    expect(within(details).getByText('Christmas Day')).toBeInTheDocument()
    expect(within(details).getByText('Friday, Dec 25, 2026')).toBeInTheDocument()
    expect(within(details).getByText('US holidays')).toBeInTheDocument()
    expect(within(details).getByText('Everyone on the US calendar, 2 people here')).toBeInTheDocument()
    expect(within(details).getByText('Adrian Cole, Bea Lin')).toBeInTheDocument()
  })

  it('shows only the icon when a holiday is too narrow, keeping the name in the tooltip', () => {
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={[off[1]]} start="2026-12-21" days={21} dayPx={20} textPx={12} height={36} />
      </div>,
    )
    const h = screen.getByTestId('holiday-block')
    expect(h).not.toHaveTextContent('Christmas Day')
    expect(h).toHaveAccessibleName('Christmas Day, Dec 25, holiday. Show details')
  })

  it('splits overlapping PTO into lanes so both labels show', () => {
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks
          off={[off[0], { id: 'pto-2', type: 'PTO', label: 'PTO', start: '2026-12-22', end: '2026-12-23' }]}
          start="2026-12-21"
          days={21}
          dayPx={40}
          textPx={12}
          height={60}
        />
      </div>,
    )
    const [a, b] = screen.getAllByTestId('off-block')
    expect(a.style.top).toBe('4px')
    expect(b.style.top).not.toBe('4px')
    expect(a.style.height).toBe(b.style.height)
    expect(b).toHaveTextContent('PTO')
  })
})
