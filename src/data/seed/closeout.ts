import { shiftISO } from '@/lib/dates'
import { closeoutFileName, newCloseout } from '../api/closeout'
import type { CloseoutPackageKey, CloseoutPackageStatus, CloseoutSignature, DemoDatabase, ProjectCloseout } from '../types'

/**
 * Closeout demo data. Fixed values only (no shared random stream).
 * - P-1019 Cornerstone Chapel: closed out six weeks ago, everything signed.
 * - P-1057 Riverside PAC: closeout under way. Three high punch items block
 *   final acceptance, one training session waits on the owner's signature,
 *   lighting training moved after their season opener.
 * - P-1093 Keystone Community Theater: package sent, training signed, final
 *   acceptance asked of the owner and waiting.
 * Runs after the service and lessons seed.
 */

const stamp = (day: string, hour = 15) => `${day}T${String(hour).padStart(2, '0')}:00:00.000Z`

const sig = (over: Partial<CloseoutSignature> = {}): CloseoutSignature => ({
  requestedFromId: null,
  requestedById: null,
  requestedAt: null,
  signedName: null,
  signedById: null,
  recordedById: null,
  signedAt: null,
  note: '',
  ...over,
})

function setPackage(
  db: DemoDatabase,
  c: ProjectCloseout,
  key: CloseoutPackageKey,
  status: CloseoutPackageStatus,
  ownerId: string,
  filedDay: string | null,
  sentDay: string | null,
  sentTo: string[] = [],
) {
  const project = db.projects.find((p) => p.id === c.projectId)!
  const p = c.package.find((x) => x.key === key)!
  Object.assign(p, {
    status,
    ownerId,
    fileName: filedDay ? closeoutFileName(project, key) : null,
    filedById: filedDay ? ownerId : null,
    filedAt: filedDay ? stamp(filedDay, 14) : null,
    sentAt: sentDay ? stamp(sentDay, 16) : null,
    sentToIds: sentDay ? sentTo : [],
  })
}

function ensureContact(db: DemoDatabase, id: string, name: string, email: string, company: string, role: string) {
  if (!db.contacts.some((c) => c.id === id)) db.contacts.push({ id, name, email, company, role })
}

export function seedCloseout(db: DemoDatabase, today: string) {
  const iso = (n: number) => shiftISO(today, n)
  const user = (id: string, fallback: string) => (db.users.some((u) => u.id === id) ? id : fallback)

  // ---------- P-1019, closed out ----------
  const cs = db.projects.find((p) => p.id === 'p-p-1019')
  if (cs) {
    const c = newCloseout(cs.id)
    const done = cs.substantialCompletion
    const d = (n: number) => shiftISO(done, n)
    const gary = 'c-gary-whitman'
    setPackage(db, c, 'asbuilt', 'Sent', 'u-sam-rivera', d(-6), d(-2), [gary])
    setPackage(db, c, 'om', 'Sent', cs.pmId, d(-5), d(-2), [gary])
    setPackage(db, c, 'configs', 'Filed', 'u-ryan-feld', d(-4), null)
    setPackage(db, c, 'warranty', 'Sent', cs.pmId, d(-3), d(-1), [gary])
    c.training = [
      ['Audio console and DSP presets', 'Audio DSP', -9, 4, 'u-ryan-feld'],
      ['Video switching, stream encoder and record', 'Video Switching', -8, 3, 'u-ryan-feld'],
      ['Touch panels and system shutdown', 'Control System', -8, 2, 'u-wes-harlan'],
    ].map(([title, system, day, hours, trainer], i) => ({
      id: `trn-p-1019-${i}`,
      title: title as string,
      system: system as string,
      date: d(day as number),
      hours: hours as number,
      trainerId: user(trainer as string, cs.pmId),
      attendees: ['Gary Whitman', 'Sunday tech team (6)'],
      signature: sig({ signedName: 'Gary Whitman', recordedById: cs.pmId, signedAt: stamp(d(day as number), 20) }),
    }))
    c.tasks.forEach((t, i) => Object.assign(t, { done: true, doneById: cs.pmId, doneAt: stamp(d(i)) }))
    c.finalAcceptance = sig({
      requestedFromId: gary,
      requestedById: cs.pmId,
      requestedAt: stamp(d(-1)),
      signedName: 'Gary Whitman',
      recordedById: cs.pmId,
      signedAt: stamp(done, 18),
      note: 'Signed at the final walk with the lead pastor.',
    })
    c.closedAt = stamp(d(5))
    c.closedById = cs.pmId
    c.certificateFileName = closeoutFileName(cs, 'certificate')
    db.closeouts.push(c)
  }

  // ---------- P-1057, closeout under way ----------
  const rv = db.projects.find((p) => p.code === 'P-1057' || p.key === 'P-1057')
  if (rv) {
    const c = newCloseout(rv.id)
    const steve = 'c-steve-park'
    ensureContact(db, 'c-lena-ortiz', 'Lena Ortiz', 'lortiz@riversidearts.example', 'City of Riverside Arts Commission', 'Venue technical director')
    const de = db.projectMembers.find((m) => m.projectId === rv.id && m.role === 'de')?.userId ?? rv.pmId
    const programmer = db.projectMembers.find((m) => m.projectId === rv.id && m.role === 'programmer')?.userId ?? rv.pmId
    const lead = db.projectMembers.find((m) => m.projectId === rv.id && m.role === 'lead')?.userId ?? rv.pmId
    setPackage(db, c, 'asbuilt', 'In progress', de, null, null)
    setPackage(db, c, 'om', 'Filed', rv.pmId, iso(-2), null)
    setPackage(db, c, 'configs', 'Filed', programmer, iso(-3), null)
    setPackage(db, c, 'warranty', 'Not started', rv.pmId, null, null)
    c.package.find((p) => p.key === 'warranty')!.ownerId = null
    c.training = [
      {
        id: 'trn-p-1057-0',
        title: 'Audio console, DSP and assistive listening',
        system: 'Audio DSP',
        date: iso(-3),
        hours: 4,
        trainerId: programmer,
        attendees: ['Lena Ortiz', 'House audio crew (4)'],
        signature: sig({ signedName: 'Lena Ortiz', recordedById: rv.pmId, signedAt: stamp(iso(-3), 21), note: 'Paper sign in sheet scanned to 4340.' }),
      },
      {
        id: 'trn-p-1057-1',
        title: 'Video, projection and touch panels',
        system: 'Control System',
        date: iso(-1),
        hours: 3,
        trainerId: programmer,
        attendees: ['Lena Ortiz', 'Steve Park', 'Stage management (2)'],
        signature: sig({ requestedFromId: steve, requestedById: rv.pmId, requestedAt: stamp(iso(-1), 22) }),
      },
      {
        id: 'trn-p-1057-2',
        title: 'Lighting console and DMX network',
        system: 'Lighting Control',
        date: iso(6),
        hours: 4,
        trainerId: lead,
        attendees: ['Lena Ortiz', 'Lighting crew (3)'],
        signature: sig(),
      },
    ]
    Object.assign(c.tasks[0], { done: true, doneById: lead, doneAt: stamp(iso(-2)) })
    db.closeouts.push(c)
  }

  // ---------- P-1093, waiting on final acceptance ----------
  const ks = db.projects.find((p) => p.code === 'P-1093' || p.key === 'P-1093')
  if (ks) {
    const c = newCloseout(ks.id)
    const company = db.organizations.find((o) => o.id === ks.clientOrgId)?.name ?? 'Keystone Theater Trust'
    ensureContact(db, 'c-nora-fitch', 'Nora Fitch', 'nfitch@keystonetheater.example', company, 'Executive director')
    const programmer = db.projectMembers.find((m) => m.projectId === ks.id && m.role === 'programmer')?.userId ?? ks.pmId
    setPackage(db, c, 'asbuilt', 'Filed', ks.pmId, iso(-6), null)
    setPackage(db, c, 'om', 'Sent', ks.pmId, iso(-5), iso(-4), ['c-nora-fitch'])
    setPackage(db, c, 'configs', 'Filed', programmer, iso(-6), null)
    setPackage(db, c, 'warranty', 'Sent', ks.pmId, iso(-4), iso(-4), ['c-nora-fitch'])
    c.training = [
      ['Sound system and wireless mics', 'Audio DSP', -7, 3],
      ['Stage lighting presets', 'Lighting Control', -6, 2],
    ].map(([title, system, day, hours], i) => ({
      id: `trn-p-1093-${i}`,
      title: title as string,
      system: system as string,
      date: iso(day as number),
      hours: hours as number,
      trainerId: programmer,
      attendees: ['Nora Fitch', 'Volunteer crew (5)'],
      signature: sig({ signedName: 'Nora Fitch', recordedById: ks.pmId, signedAt: stamp(iso(day as number), 23) }),
    }))
    Object.assign(c.tasks[0], { done: true, doneById: ks.pmId, doneAt: stamp(iso(-3)) })
    Object.assign(c.tasks[1], { done: true, doneById: ks.pmId, doneAt: stamp(iso(-2)) })
    c.finalAcceptance = sig({ requestedFromId: 'c-nora-fitch', requestedById: ks.pmId, requestedAt: stamp(iso(-1), 17) })
    db.closeouts.push(c)
  }
}
