import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { holidayLabelFit, holidayPattern, holidayTheme, labelSlot, shortHolidayName, shortLabel } from '../holidayTheme'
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
    expect(pto).toHaveAttribute('title', 'Adrian - PTO, Dec 21 to Dec 31')
    const holidays = screen.getAllByTestId('holiday-block')
    expect(holidays.map((h) => h.dataset.theme)).toEqual(['christmas', 'plain'])
    expect(holidays[0]).toHaveTextContent('Christmas Day')
    expect(holidays[0]).toHaveAttribute('title', 'Christmas Day, Dec 25')
    // The PTO label sits in the days before Christmas, not under it
    const label = screen.getByTestId('off-label')
    expect(label).toHaveTextContent('Adrian - PTO')
    expect(label.style.left).toBe('0px')
    expect(parseFloat(label.style.width)).toBeLessThanOrEqual(320)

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

  it('stacks holidays over PTO over No travel in one band, labels in the free parts', () => {
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks
          off={[
            { id: 'h', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
            { id: 'nt', type: 'NoTravel', label: 'No Travel for the rest of the year', start: '2026-12-21', end: '2027-01-01' },
            { id: 'pto', type: 'PTO', label: 'PTO - Christmas', start: '2026-12-24', end: '2026-12-25' },
          ]}
          start="2026-12-21"
          days={21}
          dayPx={40}
          textPx={12}
          height={60}
        />
      </div>,
    )
    // Same height for all: no lanes
    const nt = screen.getByTestId('no-travel-block')
    const pto = screen.getByTestId('off-block')
    expect(nt.className).toContain('inset-y-1')
    expect(pto.className).toContain('inset-y-1')
    // Drawing order: No travel first (bottom), then PTO, then the holiday on top
    const order = [...document.querySelectorAll('[data-testid$="block"]')].map((e) => e.getAttribute('data-testid'))
    expect(order).toEqual(['no-travel-block', 'off-block', 'holiday-block'])
    // No travel's name does not fit before the PTO, so it goes in the free days after Christmas; PTO's one free day before Christmas shows its short name
    const [ntLabel, ptoLabel] = screen.getAllByTestId('off-label')
    expect(ntLabel).toHaveTextContent('No Travel for the rest of the year')
    expect(parseFloat(ntLabel.style.left)).toBeGreaterThanOrEqual(200)
    expect(ptoLabel).toHaveTextContent(/^PTO$/)
    expect(ptoLabel.style.left).toBe('120px')
  })

  it('keeps a short block name inside its block, shortened, with the full name on hover', () => {
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks
          off={[
            { id: 'pto', type: 'PTO', label: 'Adrian - PTO for the holidays', start: '2026-12-21', end: '2026-12-24' },
            { id: 'h', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
          ]}
          start="2026-12-21"
          days={21}
          dayPx={14}
          textPx={12}
          height={36}
          obstacles={[{ left: 140, width: 28 }]}
        />
      </div>,
    )
    // PTO is 56px wide: its label stays inside it, cut to the part before the dash
    const [pto] = screen.getAllByTestId('off-label')
    expect(pto).toHaveTextContent(/^Adrian$/)
    expect(parseFloat(pto.style.left) + parseFloat(pto.style.width)).toBeLessThanOrEqual(56)
    expect(screen.getByTestId('off-block')).toHaveAttribute('title', expect.stringContaining('Adrian - PTO for the holidays'))
    // Christmas is one 14px day: icon only, no name drawn outside it
    expect(screen.getAllByTestId('off-label')).toHaveLength(1)
    expect(screen.getByTestId('holiday-block')).toHaveAttribute('title', expect.stringContaining('Christmas Day'))
  })

  it('shortens a name to fit, or drops it when too little would show', () => {
    const name = 'Macon-Bibb Arena - AV (Chris) (Due Dec 30)'
    expect(shortLabel(name, 400, 12)).toBe(name)
    expect(shortLabel(name, 160, 12)).toBe('Macon-Bibb Arena - AV')
    expect(shortLabel(name, 120, 12)).toBe('Macon-Bibb Arena')
    expect(shortLabel(name, 50, 12)).toBe('Macon\u2026')
    expect(shortLabel(name, 20, 12)).toBe('')
    expect(shortLabel('PTO / Comp Time - CR, COTC, TC', 70, 12)).toBe('PTO')
  })

})
