import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { holidayLabelFit, holidayPattern, holidayTheme, labelSlot, shortHolidayName, shortLabel } from '../holidayTheme'
import { OffBlocks } from '../OffBlocks'
import { packLanes } from '../layout'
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

  // Each block in its own lane, the way the timeline packs them
  const laneOf = (list: TimelineOff[]) => {
    const { lanes } = packLanes(list)
    return (t: TimelineOff) => ({ top: 6 + (lanes.get(t.id) ?? 0) * 34, height: 30 })
  }

  it('gives holidays and PTO their own lanes and shows holiday details on click', async () => {
    const user = userEvent.setup()
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={off} start="2026-12-21" days={21} dayPx={80} textPx={12} laneOf={laneOf(off)} />
      </div>,
    )
    const pto = screen.getByTestId('off-block')
    expect(pto).toHaveAttribute('title', 'Adrian - PTO, Dec 21 to Dec 31')
    expect(screen.getByTestId('off-label')).toHaveTextContent('Adrian - PTO')
    const holidays = screen.getAllByTestId('holiday-block')
    expect(holidays.map((h) => h.dataset.theme)).toEqual(['christmas', 'plain'])
    expect(holidays[0]).toHaveTextContent('Christmas Day')
    expect(holidays[0]).toHaveAttribute('title', 'Christmas Day, Dec 25')
    // Christmas sits inside the PTO's dates, so it gets a lane below it, never on top
    expect(pto.style.top).toBe('6px')
    expect(holidays[0].style.top).toBe('40px')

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
        <OffBlocks off={[off[1]]} start="2026-12-21" days={21} dayPx={20} textPx={12} laneOf={laneOf([off[1]])} />
      </div>,
    )
    const h = screen.getByTestId('holiday-block')
    expect(h).not.toHaveTextContent('Christmas Day')
    expect(h).toHaveAccessibleName('Christmas Day, Dec 25, holiday. Show details')
  })

  it('never lets holidays, PTO and No travel overlap', () => {
    const list: TimelineOff[] = [
      { id: 'h', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
      { id: 'nt', type: 'NoTravel', label: 'No Travel for the rest of the year', start: '2026-12-21', end: '2027-01-01' },
      { id: 'pto', type: 'PTO', label: 'PTO - Christmas', start: '2026-12-24', end: '2026-12-25' },
    ]
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={list} start="2026-12-21" days={21} dayPx={40} textPx={12} laneOf={laneOf(list)} />
      </div>,
    )
    const tops = [screen.getByTestId('no-travel-block'), screen.getByTestId('off-block'), screen.getByTestId('holiday-block')].map((e) => e.style.top)
    expect(new Set(tops).size).toBe(3)
    expect(screen.getByTestId('no-travel-block')).toHaveTextContent('No Travel for the rest of the year')
    expect(screen.getByTestId('off-block')).toHaveTextContent('PTO - Christmas')
  })

  it('keeps a short block name inside its block, shortened, with the full name on hover', () => {
    const list: TimelineOff[] = [
      { id: 'pto', type: 'PTO', label: 'Adrian - PTO for the holidays', start: '2026-12-21', end: '2026-12-24' },
      { id: 'h', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
    ]
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={list} start="2026-12-21" days={21} dayPx={14} textPx={12} laneOf={laneOf(list)} />
      </div>,
    )
    // PTO is 56px wide: its label stays inside it, cut to the part before the dash
    expect(screen.getByTestId('off-label')).toHaveTextContent(/^Adrian$/)
    expect(screen.getByTestId('off-block')).toHaveAttribute('title', expect.stringContaining('Adrian - PTO for the holidays'))
    // Christmas is one 14px day: icon only, no name drawn
    expect(screen.getAllByTestId('off-label')).toHaveLength(1)
    expect(screen.getByTestId('holiday-block')).toHaveAttribute('title', expect.stringContaining('Christmas Day'))
  })

  it('keeps a name in view when its block starts off screen to the left', () => {
    const list: TimelineOff[] = [
      { id: 'pto', type: 'PTO', label: 'Adrian - PTO', start: '2026-12-21', end: '2026-12-31' },
      { id: 'h', type: 'Holiday', label: 'Christmas Day', start: '2026-12-21', end: '2026-12-23' },
    ]
    render(
      <div style={{ position: 'relative' }}>
        <OffBlocks off={list} start="2026-12-21" days={21} dayPx={40} textPx={12} laneOf={laneOf(list)} viewLeft={200} />
      </div>,
    )
    // PTO is 440px wide and the screen starts 200px into it: the name moves to the visible part
    const label = screen.getByTestId('off-label')
    expect(label).toHaveTextContent('Adrian - PTO')
    expect(label.style.marginLeft).toBe('200px')
    // Christmas is 120px wide: it moves only as far as leaves 40px to show it
    expect(screen.getByTestId('holiday-block').style.paddingLeft).toBe('84px')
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
