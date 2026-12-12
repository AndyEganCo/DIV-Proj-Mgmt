import { pinToday } from '@/lib/dates'
import {
  addTrainingSession,
  buildCloseoutView,
  closeOutProject,
  closeoutFileName,
  fileCloseoutItem,
  getPortalCloseout,
  handOffToService,
  recordCloseoutSignature,
  requestCloseoutSignoff,
  sendCloseoutItem,
  setCloseoutTask,
  signCloseoutAsClient,
  signInAs,
} from '../api'
import { read, resetDemo, write } from '../store'

const TODAY = '2026-12-12'
const RIVERSIDE = 'p-p-1057'
const KEYSTONE = 'p-p-1093'
const step = (projectId: string, key: string) => buildCloseoutView(read(), projectId, TODAY).steps.find((s) => s.key === key)!

describe('project closeout', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('names files the DPC way', () => {
    const p = { number: 'HOWATLAN-0021157', name: 'Riverside Performing Arts Center' }
    expect(closeoutFileName(p, 'asbuilt')).toBe('0021157 Riverside Performing As Built.pdf')
    expect(closeoutFileName(p, 'om')).toBe('0021157 Riverside Performing O&M Manual.pdf')
    expect(closeoutFileName(p, 'certificate')).toBe('0021157 Certificate of Completion.pdf')
  })

  it('seeds three closeouts in different states', () => {
    const closed = buildCloseoutView(read(), 'p-p-1019', TODAY)
    expect(closed.closeout.closedAt).not.toBeNull()
    expect(closed.closeout.certificateFileName).toMatch(/Certificate of Completion/)

    const rv = buildCloseoutView(read(), RIVERSIDE, TODAY)
    expect(rv.punch.openHigh).toBeGreaterThan(0)
    expect(rv.canRequestFinal).toBe(false)
    expect(step(RIVERSIDE, 'punch').state).toBe('blocked')
    expect(rv.training.map((t) => !!t.signature.signedAt)).toEqual([true, false, false])
    expect(rv.package.find((p) => p.key === 'asbuilt')!.folderPath).toBe('4000-ISSUED_DOCS/4300-FINAL_DOCS/4310-Drawings')

    const ks = buildCloseoutView(read(), KEYSTONE, TODAY)
    expect(ks.finalAcceptance.requestedFromName).toBe('Nora Fitch')
    expect(ks.finalAcceptance.signedAt).toBeNull()
  })

  it('files the As Built set to 4310 and issues an As Built revision on the drawing set', async () => {
    await fileCloseoutItem(RIVERSIDE, 'asbuilt')
    const db = read()
    const set = db.documents.find((d) => d.projectId === RIVERSIDE && d.type === 'Drawing Set')!
    const rev = db.revisions.find((r) => r.id === set.currentRevisionId)!
    expect(rev.purpose).toBe('As Built')
    expect(set.clientVisible).toBe(true)
    expect(step(RIVERSIDE, 'asbuilt').state).toBe('done')
    expect(db.activity.some((a) => a.entity === 'closeout' && a.field === 'package:asbuilt' && a.newValue === 'Filed')).toBe(true)
  })

  it('needs a file before sending, and emails the owner when sent', async () => {
    await expect(sendCloseoutItem(RIVERSIDE, 'warranty', ['c-steve-park'])).rejects.toThrow(/File it/)
    await sendCloseoutItem(RIVERSIDE, 'om', ['c-steve-park'])
    expect(step(RIVERSIDE, 'om').state).toBe('done')
    expect(read().outbox[0].to).toContain('spark@riversidearts.example')
  })

  it('blocks final acceptance while high punch items are open', async () => {
    await expect(requestCloseoutSignoff(RIVERSIDE, { kind: 'final' }, 'c-steve-park')).rejects.toThrow(/high priority/)
  })

  it('records final acceptance on site with open punch as exceptions, then hands off to service', async () => {
    const openBefore = buildCloseoutView(read(), KEYSTONE, TODAY).punch.open
    await recordCloseoutSignature(KEYSTONE, { kind: 'final' }, 'Nora Fitch', 'Signed at the walk')
    const v = buildCloseoutView(read(), KEYSTONE, TODAY)
    expect(v.finalAcceptance.signedName).toBe('Nora Fitch')
    expect(v.closeout.exceptionIssueIds).toHaveLength(openBefore)
    expect(step(KEYSTONE, 'punch').state).toBe('done')
    const pm = read().projects.find((p) => p.id === KEYSTONE)!.pmId
    expect(read().notifications.some((n) => n.userId === pm && n.event === 'closeout.signed')).toBe(true)

    const before = read().serviceHandoffs.find((h) => h.projectId === KEYSTONE)!.items.filter((i) => i.done).length
    const { ticked } = await handOffToService(KEYSTONE)
    const h = read().serviceHandoffs.find((x) => x.projectId === KEYSTONE)!
    expect(h.items.filter((i) => i.done).length).toBe(before + ticked)
    expect(h.items.find((i) => i.key === 'training')!.done).toBe(true)
  })

  it('cannot hand off to service before final acceptance', async () => {
    await expect(handOffToService(RIVERSIDE)).rejects.toThrow(/final acceptance/)
  })

  it('adds training, asks a client account to sign, and the client signs in the portal', async () => {
    write((db) => {
      db.projectMembers.push({ projectId: KEYSTONE, userId: 'u-renee-ellison', role: 'client' })
      const ks = db.projects.find((p) => p.id === KEYSTONE)!
      db.users.find((u) => u.id === 'u-renee-ellison')!.orgId = ks.clientOrgId
    })
    const t = await addTrainingSession(KEYSTONE, { system: 'Video Switching', title: 'Projector and screen', date: TODAY, hours: 1, trainerId: 'u-marcus-bell', attendees: ['Nora Fitch'] })
    await requestCloseoutSignoff(KEYSTONE, { kind: 'training', sessionId: t.id }, 'u-renee-ellison')
    expect(read().notifications.some((n) => n.userId === 'u-renee-ellison' && n.event === 'closeout.signoffRequested')).toBe(true)

    await signInAs('u-renee-ellison')
    const portal = await getPortalCloseout(KEYSTONE)
    expect(portal.training.find((x) => x.id === t.id)!.waitingOnYou).toBe(true)
    expect(portal.package.find((p) => p.key === 'asbuilt')!.status).toBe('Coming')
    expect(portal.package.find((p) => p.key === 'om')!.status).toBe('Ready')
    await signCloseoutAsClient(KEYSTONE, { kind: 'training', sessionId: t.id }, 'Renee Ellison')
    await expect(getPortalCloseout(RIVERSIDE)).rejects.toThrow(/not found/)
    await signInAs('u-marcus-bell')
    expect(buildCloseoutView(read(), KEYSTONE, TODAY).training.find((x) => x.id === t.id)!.signature.signedById).toBe('u-renee-ellison')
  })

  it('closes out only when every step is done, and files the certificate', async () => {
    await expect(closeOutProject(KEYSTONE)).rejects.toThrow(/every closeout step/)
    // Finish Keystone by hand
    write((db) => {
      db.checklists.filter((c) => c.projectId === KEYSTONE).forEach((c) => (c.projectId = 'elsewhere'))
      db.checklists.push({ ...structuredClone(db.checklists.find((c) => c.projectId === 'p-p-1019' || c.signoffs.length === 3)!), id: 'cl-ks', projectId: KEYSTONE })
      db.serviceHandoffs.find((h) => h.projectId === KEYSTONE)!.acceptedAt = '2026-12-12T10:00:00.000Z'
      db.lessons.push({ ...structuredClone(db.lessons[0]), id: 'les-ks', projectId: KEYSTONE })
    })
    const signed = read().checklists.find((c) => c.id === 'cl-ks')!
    signed.signoffs = (['lead', 'de', 'pm'] as const).map((role) => ({ role, userId: 'u-marcus-bell', at: '2026-12-10T10:00:00.000Z' }))
    await setCloseoutTask(KEYSTONE, 'invoice', true)
    await recordCloseoutSignature(KEYSTONE, { kind: 'final' }, 'Nora Fitch')
    await fileCloseoutItem(KEYSTONE, 'asbuilt').catch(() => undefined)
    const v = buildCloseoutView(read(), KEYSTONE, TODAY)
    expect(v.steps.filter((s) => s.state !== 'done').map((s) => s.key)).toEqual([])
    await closeOutProject(KEYSTONE)
    const after = buildCloseoutView(read(), KEYSTONE, TODAY)
    expect(after.closeout.certificateFileName).toBe('0021193 Certificate of Completion.pdf')
    expect(after.project.stage).toBe('closeout')
  })
})
