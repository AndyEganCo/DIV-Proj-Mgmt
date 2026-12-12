import type { IssueRow } from '@/data/api'
import { boardColumns, boardKey, moveMessage } from '../board'
import { parseIssueQuery, toSearchParams, DEFAULT_QUERY } from '../query'

const row = (id: string, over: Partial<IssueRow> = {}) =>
  ({ id, status: 'Not Started', assigneeId: null, assigneeName: '', assigneeAvatarColor: null, system: 'Audio', ...over }) as IssueRow

describe('boardColumns', () => {
  const rows = [
    row('a', { status: 'In Progress', assigneeId: 'u-wes', assigneeName: 'Wes Harlan', system: 'Video' }),
    row('b', { status: 'In Progress', assigneeId: 'u-aisha', assigneeName: 'Aisha Morgan' }),
    row('c', { system: '' }),
  ]

  it('has a column for every status, in workflow order, keeping row order', () => {
    const cols = boardColumns(rows, 'status')
    expect(cols.map((c) => c.key)).toEqual(['Not Started', 'In Progress', 'Waiting on Info', 'On Hold', 'Complete', 'Cancelled'])
    expect(cols[1].rows.map((r) => r.id)).toEqual(['a', 'b'])
    expect(cols.filter((c) => c.closes).map((c) => c.key)).toEqual(['Complete', 'Cancelled'])
  })

  it('groups by assignee with Unassigned first and the team as empty drop targets', () => {
    const cols = boardColumns(rows, 'assignee', { people: [{ id: 'u-luis', name: 'Luis Ortega', avatarColor: '#123456' }] })
    expect(cols.map((c) => c.label)).toEqual(['Unassigned', 'Aisha Morgan', 'Luis Ortega', 'Wes Harlan'])
    expect(cols[0].rows.map((r) => r.id)).toEqual(['c'])
    expect(cols[2].rows).toEqual([])
  })

  it('groups by system and puts issues with no system last', () => {
    const cols = boardColumns(rows, 'system')
    expect(cols.map((c) => c.label)).toEqual(['Audio', 'Video', 'No system'])
  })

  it('shows a move that is still saving in its new column', () => {
    const cols = boardColumns(rows, 'status', { pending: { c: 'On Hold' } })
    expect(cols.find((c) => c.key === 'On Hold')!.rows.map((r) => r.id)).toEqual(['c'])
    expect(cols.find((c) => c.key === 'Not Started')!.rows).toEqual([])
  })
})

describe('board helpers', () => {
  it('reads the column key for each grouping', () => {
    const r = row('x', { status: 'On Hold', assigneeId: 'u-1', system: 'DSP' })
    expect([boardKey(r, 'status'), boardKey(r, 'assignee'), boardKey(r, 'system')]).toEqual(['On Hold', 'u-1', 'DSP'])
    expect(boardKey(row('y'), 'assignee')).toBe('')
  })

  it('words a move plainly', () => {
    expect(moveMessage('T-0004', 'status', { key: 'On Hold', label: 'On Hold' })).toBe('T-0004 moved to On Hold')
    expect(moveMessage('T-0004', 'assignee', { key: 'u-1', label: 'Wes Harlan' })).toBe('T-0004 assigned to Wes Harlan')
    expect(moveMessage('T-0004', 'assignee', { key: '', label: 'Unassigned' })).toBe('T-0004 is now unassigned')
  })

  it('keeps layout and grouping in the link, short when default', () => {
    expect(toSearchParams(DEFAULT_QUERY).toString()).toBe('')
    const q = parseIssueQuery(new URLSearchParams('layout=board&group=assignee'))
    expect(q).toMatchObject({ layout: 'board', group: 'assignee' })
    expect(toSearchParams(q).toString()).toBe('layout=board&group=assignee')
    expect(parseIssueQuery(new URLSearchParams('layout=grid&group=nope'))).toMatchObject({ layout: 'list', group: 'status' })
  })
})
