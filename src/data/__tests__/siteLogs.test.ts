import {
  addSiteLogPhotos,
  buildStatusSnapshot,
  buildWeekRollup,
  canWriteSiteLog,
  deleteSiteLogDraft,
  deliveryCandidates,
  getSiteLog,
  listMyTodaySiteLogs,
  listSiteLogs,
  signInAs,
  signOffProblems,
  signSiteLog,
  siteLogSuggestions,
  startSiteLog,
  suggestNarrative,
  updateSiteLog,
  weekStartOf,
} from '../api'
import { read, resetDemo, write } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'
import type { SiteLog } from '../types'

const WES = 'u-wes-harlan'
const MARCUS = 'u-marcus-bell'
const GRACE = 'p-p-1042'

beforeEach(async () => {
  resetDemo()
  await signInAs(WES)
})

const blank = (over: Partial<SiteLog> = {}): Pick<SiteLog, 'crew' | 'work' | 'delays' | 'deliveries'> => ({
  crew: [{ id: 'c1', userId: null, name: 'Ray Dalton', company: 'Peachtree Electric', hours: 8 }],
  work: [{ id: 'w1', area: 'Stage', locationId: null, description: 'Set stage boxes' }],
  delays: [],
  deliveries: [],
  ...over,
})

describe('seeded daily logs', () => {
  it('has signed logs on the projects with crews on site, newest first', async () => {
    const logs = await listSiteLogs(GRACE)
    expect(logs.length).toBe(10)
    expect(logs.every((l) => l.status === 'signed')).toBe(true)
    expect(logs[0].date > logs[1].date).toBe(true)
    expect(logs.every((l) => l.date < todayISO())).toBe(true)
    expect(read().siteLogs.some((l) => l.projectId === 'p-p-1057')).toBe(true)
    expect(read().siteLogs.some((l) => l.projectId === 'p-p-1063')).toBe(false)
  })

  it('names the late PO in the crew delay notes', () => {
    const notes = read().siteLogs.flatMap((l) => l.delays).filter((d) => d.cause === 'Material not on site')
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.every((d) => /PO-\d+/.test(d.description))).toBe(true)
  })
})

describe('sign off rules', () => {
  it('needs crew with hours and work by area', () => {
    expect(signOffProblems(blank())).toEqual([])
    expect(signOffProblems(blank({ crew: [] }))).toContain('Add who was on site.')
    expect(signOffProblems(blank({ crew: [{ id: 'c', userId: null, name: 'A', company: 'B', hours: 0 }] }))[0]).toMatch(/hours/)
    expect(signOffProblems(blank({ work: [] }))[0]).toMatch(/work completed/)
    expect(signOffProblems(blank({ delays: [{ id: 'd', cause: 'Waiting on GC', hoursLost: 2, description: ' ' }] }))[0]).toMatch(/delay/)
    expect(
      signOffProblems(blank({ deliveries: [{ id: 'x', shipmentId: null, poNumber: 'PO-1', description: 'Mounts', condition: 'Damaged', note: '' }] }))[0],
    ).toMatch(/damaged or short/)
  })

  it('lets the field team and the PM write logs, not a DE', () => {
    const db = read()
    expect(canWriteSiteLog(db, WES, GRACE)).toBe(true)
    expect(canWriteSiteLog(db, MARCUS, GRACE)).toBe(true)
    const de = db.projectMembers.find((m) => m.projectId === GRACE && m.role === 'de' && !db.users.find((u) => u.id === m.userId)?.appRole.includes('admin'))!
    expect(canWriteSiteLog(db, de.userId, GRACE)).toBe(false)
  })
})

describe('writing a log', () => {
  it('starts today with the field crew, reopens the same draft, then signs and notifies the PM', async () => {
    const log = await startSiteLog(GRACE)
    expect(log.status).toBe('draft')
    expect(log.date).toBe(todayISO())
    expect(log.crew.some((c) => c.userId === WES)).toBe(true)
    expect((await startSiteLog(GRACE)).id).toBe(log.id)

    await updateSiteLog(log.id, { weather: 'Clear', work: [{ id: 'w', area: 'FOH Booth', locationId: null, description: 'Patched the FOH rack' }] })
    await addSiteLogPhotos(log.id, [{ name: 'rack', url: '/demo/site/rack.svg', caption: 'FOH rack' }])
    const before = read().notifications.length
    const signed = await signSiteLog(log.id, {
      delays: [{ id: 'd', cause: 'Waiting on GC', hoursLost: 3, description: 'Lift blocked' }],
    })
    expect(signed.status).toBe('signed')
    expect(signed.signedById).toBe(WES)
    expect(signed.photos).toHaveLength(1)
    const note = read().notifications.slice(0, read().notifications.length - before).find((n) => n.event === 'siteLog.submitted')
    expect(note?.userId).toBe(MARCUS)
    expect(note?.title).toMatch(/3 hours lost/)
    expect(note?.link).toBe(`/projects/${GRACE}/logs/${log.id}`)
    expect(read().activity.some((a) => a.entity === 'siteLog' && a.entityId === log.id && a.action === 'signed')).toBe(true)

    await expect(updateSiteLog(log.id, { notes: 'late edit' })).rejects.toThrow(/locked/)
  })

  it('refuses to sign without work and deletes a draft', async () => {
    const log = await startSiteLog(GRACE, shiftISO(todayISO(), 1))
    await expect(signSiteLog(log.id)).rejects.toThrow(/work completed/)
    await deleteSiteLogDraft(log.id)
    expect(read().siteLogs.some((l) => l.id === log.id)).toBe(false)
  })

  it('shows the log with areas, crew and next and previous links', async () => {
    const id = read().siteLogs.filter((l) => l.projectId === GRACE).sort((a, b) => a.date.localeCompare(b.date))[1].id
    const view = (await getSiteLog(id))!
    expect(view.canEdit).toBe(false)
    expect(view.prevId).not.toBeNull()
    expect(view.areas.some((a) => a.name === 'Main Auditorium')).toBe(true)
    expect(view.areas.some((a) => a.name === 'Audio DSP')).toBe(true)
  })

  it('lists today for an install lead on site', async () => {
    const rows = await listMyTodaySiteLogs()
    expect(rows.map((r) => r.projectId)).toContain(GRACE)
    expect(rows.every((r) => r.logId === null)).toBe(true)
  })
})

describe('deliveries', () => {
  it('offers shipments that arrived or are due that day', () => {
    const db = read()
    const po = db.purchaseOrders.find((p) => p.projectId === GRACE)!
    const date = shiftISO(todayISO(), 2)
    write((d) => {
      const s = d.shipments.find((x) => x.poId === po.id)!
      s.deliveredDate = date
    })
    expect(deliveryCandidates(read(), GRACE, date).map((c) => c.poNumber)).toContain(po.number)
  })
})

describe('weekly rollup and the status report', () => {
  it('totals the signed logs for a week', () => {
    const db = read()
    const last = db.siteLogs.filter((l) => l.projectId === GRACE).sort((a, b) => b.date.localeCompare(a.date))[0]
    const week = buildWeekRollup(db, GRACE, weekStartOf(last.date))
    const logs = db.siteLogs.filter((l) => l.projectId === GRACE && weekStartOf(l.date) === week.weekOf)
    expect(week.daysLogged).toBe(logs.length)
    expect(week.crewHours).toBe(logs.reduce((s, l) => s + l.crew.reduce((x, c) => x + c.hours, 0), 0))
    expect(week.crewHours).toBe(week.divHours + week.subHours)
    expect(week.days.slice(0, 5)).toHaveLength(5)
    expect(week.people[0].hours).toBeGreaterThanOrEqual(week.people[week.people.length - 1].hours)
  })

  it('flags workdays up to today with no signed log', () => {
    const empty = buildWeekRollup(read(), 'p-p-1063', '2026-12-07', '2026-12-09')
    expect(empty.missingDays).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
    expect(empty.daysLogged).toBe(0)
  })

  it('feeds work, lost time and site activity into the status report', () => {
    const db = read()
    const today = todayISO()
    write((d) =>
      d.siteLogs.push({
        ...structuredClone(d.siteLogs.find((l) => l.projectId === GRACE)!),
        id: 'sl-test',
        date: today,
        work: [{ id: 'w', area: 'Lobby', locationId: null, description: 'Set the lobby speakers' }],
        delays: [{ id: 'd', cause: 'Site access', hoursLost: 9, description: 'Building locked until noon' }],
      }),
    )
    const s = siteLogSuggestions(read(), GRACE, today)
    expect(s.completed).toContain('Lobby: set the lobby speakers')
    expect(s.risks.some((r) => r.startsWith('9 crew hours lost to site access'))).toBe(true)
    const n = suggestNarrative(read(), GRACE, today)
    expect(n.completed).toContain('Lobby: set the lobby speakers')
    const snap = buildStatusSnapshot(db, GRACE, today)!
    expect(snap.siteActivity?.daysLogged).toBeGreaterThan(0)
    expect(snap.siteActivity?.delayHours).toBeGreaterThanOrEqual(9)
    expect(buildStatusSnapshot(db, 'p-p-1063', today)!.siteActivity).toBeUndefined()
  })
})
