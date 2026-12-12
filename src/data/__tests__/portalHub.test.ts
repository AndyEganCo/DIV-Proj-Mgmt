import {
  answerPortalRfi,
  getPortalDecisions,
  getPortalItem,
  getPortalOverview,
  getPortalPeople,
  getPortalService,
  getPortalSiteUpdates,
  listClientMessagesForTeam,
  listPortalChangeOrders,
  listPortalDocuments,
  listPortalItems,
  listPortalMessages,
  listPortalResources,
  requestPortalService,
  sendPortalMessage,
  signInAs,
} from '../api'
import { read, resetDemo } from '../store'

const P = 'p-p-1042'
const PM = 'u-marcus-bell'
const CLIENT = 'u-renee-ellison'
const CONTRACTOR = 'u-tasha-greene'

describe('client portal hub', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(CLIENT)
  })

  it('collects everything waiting on the owner: sign offs, the CO to sign and their RFI', async () => {
    const o = await getPortalOverview(P)
    const kinds = new Set(o.waiting.map((w) => w.kind))
    expect(kinds).toEqual(new Set(['signOff', 'changeOrder', 'rfi']))
    expect(o.waiting.find((w) => w.kind === 'rfi')).toMatchObject({ ref: 'RFI-06', title: 'Owner furnished PTZ cameras' })
    expect(o.schedule.milestones.length).toBeGreaterThan(3)
    expect(o.schedule.percentComplete).toBeGreaterThan(0)
    expect(o.team[0]).toMatchObject({ name: 'Marcus Bell', role: 'Project manager' })
  })

  it('lets the owner answer their RFI, which hands it back to the Div author', async () => {
    const rfi = read().rfis.find((r) => r.projectId === P && r.seq === 6)!
    await answerPortalRfi(rfi.id, 'They are SDI only. Add the converters.')
    const after = read().rfis.find((r) => r.id === rfi.id)!
    expect(after.status).toBe('Answered')
    expect(after.ballInCourt).toEqual({ kind: 'user', id: after.authorId })
    const d = await getPortalDecisions(P)
    expect(d.rfis.find((r) => r.id === rfi.id)!.answer).toMatchObject({ byName: 'Renee Ellison' })
    // An RFI with the architect is not theirs to answer
    const architects = read().rfis.find((r) => r.projectId === P && r.seq === 5)!
    await expect(answerPortalRfi(architects.id, 'ok')).rejects.toThrow(/not waiting on you/)
  })

  it('shows only signed logs, without delays or safety, and published reports', async () => {
    const s = await getPortalSiteUpdates(P)
    expect(s.days.length).toBe(read().siteLogs.filter((l) => l.projectId === P && l.status === 'signed').length)
    expect(Object.keys(s.days[0])).not.toContain('delays')
    expect(Object.keys(s.days[0])).not.toContain('safety')
    expect(s.reports.every((r) => r.summary)).toBe(true)
  })

  it('logs a service request as a ticket and tells the PM', async () => {
    const { number } = await requestPortalService(P, { title: 'Lobby display will not wake', system: 'Display Walls', details: '', urgent: true })
    const t = read().serviceTickets.find((x) => x.number === number)!
    expect(t).toMatchObject({ projectId: P, priority: 'Critical', reportedBy: 'Renee Ellison (portal)' })
    expect(read().notifications.some((n) => n.userId === PM && n.event === 'portal.serviceRequested')).toBe(true)
    expect((await getPortalService(P)).tickets[0].number).toBe(number)
  })

  it('carries the project conversation both ways and never notifies the author', async () => {
    await sendPortalMessage(P, 'Can we move training to the 20th?')
    expect(read().notifications.some((n) => n.userId === PM && n.event === 'portal.message')).toBe(true)
    expect(read().notifications.some((n) => n.userId === CLIENT && n.event === 'portal.message')).toBe(false)
    await signInAs(PM)
    const team = await listClientMessagesForTeam(P)
    expect(team.at(-1)).toMatchObject({ body: 'Can we move training to the 20th?', side: 'client', mine: false })
    await sendPortalMessage(P, 'Yes, the 20th works.')
    expect(read().notifications.some((n) => n.userId === CLIENT && n.event === 'portal.message')).toBe(true)
    expect(read().notifications.some((n) => n.userId === CONTRACTOR && n.event === 'portal.message')).toBe(true)
  })

  it('lists training videos ready first and the colleagues on the owner side', async () => {
    const res = await listPortalResources(P)
    expect(res[0].sharedAt).not.toBeNull()
    expect(res.at(-1)!.sharedAt).toBeNull()
    const people = await getPortalPeople(P)
    expect(people.yourSide.map((p) => p.status)).toEqual(expect.arrayContaining(['active', 'invited', 'requested']))
    expect(people.contractors).toEqual([{ name: 'Tasha Greene', company: 'Ridgeline Electric' }])
  })
})

describe('contractor portal', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(CONTRACTOR)
  })

  it('sees the schedule, assigned items and drawings only', async () => {
    const items = await listPortalItems(P)
    expect(items.length).toBe(2)
    expect(items.every((i) => read().issues.find((x) => x.id === i.id)!.assigneeId === CONTRACTOR)).toBe(true)
    await expect(getPortalItem(read().issues.find((i) => i.projectId === P && i.clientVisible)!.id)).rejects.toThrow(/not found/)
    const docs = await listPortalDocuments(P)
    expect(docs.length).toBeGreaterThan(0)
    expect(docs.every((d) => d.type === 'Drawing Set')).toBe(true)
    const o = await getPortalOverview(P)
    expect(o.audience).toBe('contractor')
    expect(o.waiting).toEqual([])
    expect(o.latestReport).toBeNull()
    expect((await getPortalSiteUpdates(P)).reports).toEqual([])
    expect((await listPortalMessages(P)).length).toBeGreaterThan(0)
  })

  it('is kept out of owner only sections', async () => {
    await expect(getPortalDecisions(P)).rejects.toThrow()
    await expect(getPortalService(P)).rejects.toThrow()
    await expect(listPortalResources(P)).rejects.toThrow()
    await expect(listPortalChangeOrders(P)).rejects.toThrow()
    await expect(requestPortalService(P, { title: 'x', system: '', details: '', urgent: false })).rejects.toThrow()
  })

  it('cannot open another project', async () => {
    await expect(getPortalOverview('p-p-1057')).rejects.toThrow('Project not found')
  })
})
