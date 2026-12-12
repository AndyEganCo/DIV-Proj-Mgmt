import {
  bomLinesToCsv,
  getRevisionDraftContext,
  getSupersededRevisionHint,
  issueRevision,
  nextRevisionLabel,
  parseBomCsv,
  previewBomRevision,
  signInAs,
} from '../api'
import { read, resetDemo } from '../store'

const DWG = 'd-p-1042-dwg'
const BOM = 'd-p-1042-bom'

describe('revision labels', () => {
  it('suggests the next label', () => {
    expect(nextRevisionLabel('IFC Rev 2')).toBe('IFC Rev 3')
    expect(nextRevisionLabel('Rev C')).toBe('Rev D')
    expect(nextRevisionLabel('Rev 0')).toBe('Rev 1')
    expect(nextRevisionLabel('DI')).toBe('IFC Rev 1')
    expect(nextRevisionLabel('Draft')).toBe('Signed')
    expect(nextRevisionLabel(null)).toBe('Rev 0')
  })
})

describe('BOM paste and CSV', () => {
  it('reads tab separated rows pasted from Excel with a header', () => {
    const { lines, errors } = parseBomCsv('Part\tMfr\tDescription\tQty\tRoom\nQSC-CORE-110F\tQSC\tDSP core\t2\tSanctuary\n')
    expect(errors).toEqual([])
    expect(lines).toEqual([{ partNumber: 'QSC-CORE-110F', manufacturer: 'QSC', description: 'DSP core', qty: 2, room: 'Sanctuary' }])
  })

  it('reads CSV with quoted commas and no header, and reports bad rows', () => {
    const { lines, errors } = parseBomCsv('SHURE-ULXD4,Shure,"Receiver, dual",4,FOH\n,Shure,No part,1,FOH\nX-1,Acme,Thing,two,Stage')
    expect(lines).toHaveLength(1)
    expect(lines[0].description).toBe('Receiver, dual')
    expect(errors.map((e) => e.row)).toEqual([2, 3])
  })

  it('round trips through bomLinesToCsv', () => {
    const current = read().revisions.find((r) => r.id === `${BOM}-c`)!.bomLines!
    expect(parseBomCsv(bomLinesToCsv(current)).lines).toEqual(current)
  })
})

describe('issue a new revision', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('suggests the next label and the project team as recipients', async () => {
    const ctx = await getRevisionDraftContext(DWG)
    expect(ctx.canIssue).toBe(true)
    expect(ctx.suggestedLabel).toBe('IFC Rev 3')
    expect(ctx.suggestedPurpose).toBe('IFC')
    expect(ctx.currentBomLines).toBeNull()
    expect(ctx.recipients.some((r) => r.kind === 'user' && r.defaultSelected)).toBe(true)
    expect(ctx.recipients.some((r) => r.kind === 'contact' && !r.defaultSelected)).toBe(true)
  })

  it('supersedes the old revision and makes the new one current', async () => {
    const result = await issueRevision({
      documentId: DWG,
      label: 'IFC Rev 3',
      purpose: 'IFC',
      changeSummary: 'Moved the FOH rack to the booth',
      fileName: 'HOWATLAN-0021142-AV IFC Rev 3.pdf',
      recipientIds: ['u-marcus-bell'],
    })
    const db = read()
    const doc = db.documents.find((d) => d.id === DWG)!
    expect(doc.currentRevisionId).toBe(result.revision.id)
    expect(db.revisions.find((r) => r.id === `${DWG}-2`)!.status).toBe('superseded')
    expect(result.revision).toMatchObject({
      status: 'current',
      sharePointVersionId: '4.0',
      fileName: 'HOWATLAN-0021142-AV IFC Rev 3.pdf',
      issuedById: 'u-marcus-bell',
    })
    expect(db.revisions.filter((r) => r.documentId === DWG && r.status === 'current')).toHaveLength(1)
    const audit = db.activity.filter((a) => a.entity === 'document' && a.entityId === DWG)
    expect(audit.find((a) => a.action === 'revised')).toMatchObject({ oldValue: 'IFC Rev 2', newValue: 'IFC Rev 3' })
    expect(audit.find((a) => a.action === 'superseded')).toMatchObject({ oldValue: 'current', newValue: 'superseded' })
  })

  it('notifies the team, emails outside contacts and logs a transmittal', async () => {
    const ctx = await getRevisionDraftContext(DWG)
    const team = ctx.recipients.filter((r) => r.defaultSelected).map((r) => r.id)
    const contact = ctx.recipients.find((r) => r.kind === 'contact')!
    const before = read().outbox.length
    const { revision, transmittal } = await issueRevision({
      documentId: DWG,
      label: 'IFC Rev 3',
      purpose: 'IFC',
      changeSummary: 'Moved the FOH rack to the booth.',
      recipientIds: [...team, contact.id],
      note: 'For coordination with the GC',
    })
    const db = read()

    expect(transmittal).toMatchObject({ revisionId: revision.id, sentById: 'u-marcus-bell', note: 'For coordination with the GC' })
    expect(transmittal.sentTo).toContain(contact.name)
    expect(db.transmittals.some((t) => t.id === transmittal.id)).toBe(true)

    const notices = db.notifications.filter((n) => n.event === 'document.revised' && n.title === 'HOWATLAN-0021142-AV IFC Rev 3 issued')
    expect(notices.length).toBe(team.filter((id) => id !== 'u-marcus-bell').length)
    expect(notices.map((n) => n.userId)).not.toContain('u-marcus-bell')
    expect(notices[0].body).toContain('Moved the FOH rack to the booth.')
    expect(notices[0].body).toContain('replaces IFC Rev 2')

    const sent = db.outbox.slice(0, db.outbox.length - before)
    const email = sent.find((o) => o.channel === 'email')!
    const teams = sent.find((o) => o.channel === 'teams')!
    expect(email.event).toBe('document.revised')
    expect(email.body).toContain('Moved the FOH rack to the booth')
    expect(email.to).toContain(db.contacts.find((c) => c.id === contact.id)!.email)
    expect(teams.body).toContain('Moved the FOH rack to the booth')
    expect(teams.to).not.toContain(contact.name)
  })

  it('counts open issues left on the superseded revision and hints at the current one', async () => {
    const db = read()
    const onRev2 = db.issues.filter((i) => i.documentRevisionId === `${DWG}-2` && i.status !== 'Complete' && i.status !== 'Cancelled')
    expect(await getSupersededRevisionHint(`${DWG}-2`)).toBeNull()
    const result = await issueRevision({ documentId: DWG, label: 'IFC Rev 3', purpose: 'IFC', changeSummary: 'Moved the FOH rack', recipientIds: [] })
    expect(result.issuesOnSupersededRev).toBe(onRev2.length)
    expect(await getSupersededRevisionHint(`${DWG}-2`)).toMatchObject({
      foundOnLabel: 'IFC Rev 2',
      currentLabel: 'IFC Rev 3',
      currentLink: `/projects/p-p-1042/documents/${DWG}`,
    })
  })

  it('previews and issues a BOM revision with its lines', async () => {
    const ctx = await getRevisionDraftContext(BOM)
    const lines = [...ctx.currentBomLines!.slice(1), { partNumber: 'NEW-PART-1', manufacturer: 'Acme', description: 'Spare', qty: 3, room: 'FOH' }]
    const preview = await previewBomRevision(BOM, lines)
    expect(preview.fromLabel).toBe('Rev C')
    expect(preview.totals.added).toBe(1)
    expect(preview.totals.removed).toBe(1)
    const { revision } = await issueRevision({
      documentId: BOM,
      label: ctx.suggestedLabel,
      purpose: 'IFC',
      changeSummary: 'Swapped one line',
      bomLines: lines,
      recipientIds: [],
    })
    expect(revision.label).toBe('Rev D')
    expect(revision.bomLines).toEqual(lines)
  })

  it('refuses bad input', async () => {
    await expect(issueRevision({ documentId: DWG, label: 'IFC Rev 2', purpose: 'IFC', changeSummary: 'x', recipientIds: [] })).rejects.toThrow(
      'already exists',
    )
    await expect(issueRevision({ documentId: DWG, label: 'IFC Rev 3', purpose: 'IFC', changeSummary: ' ', recipientIds: [] })).rejects.toThrow(
      'what changed',
    )
    await expect(issueRevision({ documentId: BOM, label: 'Rev D', purpose: 'IFC', changeSummary: 'x', recipientIds: [] })).rejects.toThrow(
      'BOM lines',
    )
    expect(read().revisions.find((r) => r.id === `${DWG}-2`)!.status).toBe('current')
  })

  it('only lets the project team issue', async () => {
    const outsider = read().users.find(
      (u) => u.appRole !== 'admin' && !read().projectMembers.some((m) => m.projectId === 'p-p-1042' && m.userId === u.id),
    )!
    await signInAs(outsider.id)
    expect((await getRevisionDraftContext(DWG)).canIssue).toBe(false)
    await expect(issueRevision({ documentId: DWG, label: 'IFC Rev 3', purpose: 'IFC', changeSummary: 'x', recipientIds: [] })).rejects.toThrow(
      'Only the PM',
    )
  })
})
