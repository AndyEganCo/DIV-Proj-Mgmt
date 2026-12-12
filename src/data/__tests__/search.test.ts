import { issueNumber, parseIssueRef, searchDatabase, searchEverything } from '../api'
import { read, resetDemo } from '../store'

beforeEach(() => resetDemo())

const first = (q: string) => searchDatabase(read(), q).groups[0]?.results[0]

describe('parseIssueRef', () => {
  it.each([
    ['T-0012', { seq: 12 }],
    ['t12', { seq: 12 }],
    ['HOWATLAN-0021142-012', { projectCode: 'HOWATLAN-0021142', seq: 12 }],
    ['p1042-12', { projectCode: 'P-1042', seq: 12 }],
    ['HOWATLAN-0021142 T-0012', { projectCode: 'HOWATLAN-0021142', seq: 12 }],
    ['P-1042T12', { projectCode: 'P-1042', seq: 12 }],
  ])('reads %s', (input, expected) => {
    expect(parseIssueRef(input)).toEqual(expected)
  })

  it.each(['HOWATLAN-0021142', 'PO-4501', 'HOWATLAN-0021142-BOM', 'speaker', ''])('ignores %s', (input) => {
    expect(parseIssueRef(input)).toBeNull()
  })
})

describe('searchEverything', () => {
  it('returns nothing for an empty query', async () => {
    expect(await searchEverything('   ')).toEqual({ query: '   ', total: 0, groups: [] })
  })

  it('puts the exact issue on top for HOWATLAN-0021142-012 and HOWATLAN-0021142 T-0012', () => {
    const issue = read().issues.find((i) => i.projectId === 'p-p-1042' && i.seq === 12)!
    for (const q of ['HOWATLAN-0021142-012', 'HOWATLAN-0021142 T-0012', 'p1042-12']) {
      const top = first(q)
      expect(top.kind).toBe('issue')
      expect(top.id).toBe(issue.id)
      expect(top.ref).toBe(`HOWATLAN-0021142 ${issueNumber(12)}`)
      expect(top.link).toBe(`/projects/p-p-1042/issues/${issue.id}`)
    }
  })

  it('finds T-0012 in every project that has one', () => {
    const db = read()
    const expected = db.issues.filter((i) => i.seq === 12).length
    const group = searchDatabase(db, 'T-0012', 50).groups[0]
    expect(group.kind).toBe('issue')
    expect(group.results.every((r) => r.ref.endsWith('T-0012'))).toBe(true)
    expect(group.total).toBeGreaterThanOrEqual(expected)
  })

  it('matches issue titles by every word typed, in any order', () => {
    const issue = read().issues.find((i) => i.title.split(' ').length >= 3)!
    const words = issue.title
      .toLowerCase()
      .split(' ')
      .filter((w) => w.length > 3)
      .slice(0, 2)
      .reverse()
    const res = searchDatabase(read(), words.join(' '), 100)
    const issues = res.groups.find((g) => g.kind === 'issue')!
    expect(issues.results.some((r) => r.id === issue.id)).toBe(true)
  })

  it('ranks closed issues below open ones with the same match', () => {
    const db = read()
    const issues = searchDatabase(db, 'T-0001', 50).groups.find((g) => g.kind === 'issue')!.results
    const firstClosed = issues.findIndex((r) => r.status === 'Complete' || r.status === 'Cancelled')
    const lastOpen = issues.map((r) => r.status === 'Complete' || r.status === 'Cancelled').lastIndexOf(false)
    if (firstClosed >= 0) expect(firstClosed).toBeGreaterThan(lastOpen)
  })

  it('finds a project by code, D365 number, name or client', () => {
    expect(first('HOWATLAN-0021157')).toMatchObject({ kind: 'project', id: 'p-p-1057', link: '/projects/p-p-1057' })
    expect(first('HOWATLAN-0021142')).toMatchObject({ kind: 'project', id: 'p-p-1042' })
    expect(first('riverside performing')).toMatchObject({ kind: 'project', id: 'p-p-1057' })
  })

  it('finds documents by number and links to the document page', () => {
    const top = first('HOWATLAN-0021142-BOM')
    expect(top).toMatchObject({ kind: 'document', id: 'd-p-1042-bom', link: '/projects/p-p-1042/documents/d-p-1042-bom' })
    expect(top.subtitle).toContain('HOWATLAN-0021142')
  })

  it('finds a PO by number with or without the dash', () => {
    expect(first('PO-4501')).toMatchObject({ kind: 'po', id: 'po-4501', title: 'Northline AV Supply' })
    expect(first('po4501')).toMatchObject({ kind: 'po', id: 'po-4501' })
  })

  it('finds a shipment by full or partial tracking number', () => {
    const s = read().shipments.find((x) => x.trackingNumber)!
    const po = read().purchaseOrders.find((p) => p.id === s.poId)!
    expect(first(s.trackingNumber)).toMatchObject({ kind: 'shipment', id: s.id, link: `/projects/${po.projectId}/shipping` })
    expect(first(s.trackingNumber.slice(0, 8))).toMatchObject({ kind: 'shipment' })
  })

  it('does not match tracking numbers on very short input', () => {
    expect(searchDatabase(read(), '76').groups.some((g) => g.kind === 'shipment')).toBe(false)
  })

  it('finds people by name and title and links to the team schedule', () => {
    expect(first('marcus')).toMatchObject({ kind: 'person', id: 'u-marcus-bell', link: '/schedule?q=Marcus%20Bell' })
    const des = searchDatabase(read(), 'director of engineering').groups.find((g) => g.kind === 'person')!
    expect(des.results.map((r) => r.id)).toContain('u-dana-whitfield')
  })

  it('caps each group and reports the full count', () => {
    const res = searchDatabase(read(), 'p', 3)
    for (const g of res.groups) {
      expect(g.results.length).toBeLessThanOrEqual(3)
      expect(g.total).toBeGreaterThanOrEqual(g.results.length)
    }
  })

  it('sees new issues right away', async () => {
    const db = read()
    db.issues.push({ ...structuredClone(db.issues[0]), id: 'i-new', seq: 4321, title: 'Zebra stripe on FOH monitor' })
    const res = await searchEverything('zebra stripe')
    expect(res.groups[0].results[0]).toMatchObject({ id: 'i-new', kind: 'issue' })
  })
})
