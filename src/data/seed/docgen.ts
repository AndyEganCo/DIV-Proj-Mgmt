import { shiftISO } from '@/lib/dates'
import { addGeneratedDocument, buildChangeOrderDraft, buildRfiDraft, buildTransmittalDraft, fileInDb } from '../api/docgen'
import type { DemoDatabase } from '../types'

/**
 * Generated Div documents on the flagship project (fixed values, no random
 * calls): the RFI form for an answered register RFI, a transmittal for a
 * submitted submittal, and a change order draft that follows the RFI answer.
 */
export function seedGeneratedDocuments(db: DemoDatabase, today: string) {
  const project = db.projects.find((p) => p.code === 'P-1042')
  if (!project) return
  const pm = project.pmId
  const at = (offset: number, hour: number) => `${shiftISO(today, offset)}T${String(hour).padStart(2, '0')}:30:00.000Z`

  // The RFI form and transmittal are laid out from the register entries, never typed twice
  const rfi = db.rfis.find((r) => r.projectId === project.id && r.subject === 'Dedicated circuits for the AV racks' && r.status !== 'Draft')
  if (rfi) {
    const source = { kind: 'rfi' as const, id: rfi.id, label: `RFI-${String(rfi.seq).padStart(2, '0')} ${rfi.subject}` }
    const form = buildRfiDraft(db, project.id, pm, source, today)
    const rfiDoc = addGeneratedDocument(db, project.id, form, source, rfi.authorId, rfi.sentAt ?? at(-12, 14))
    fileInDb(db, rfiDoc.id, rfi.authorId, rfi.sentAt ?? at(-12, 15))
  }

  const sub = db.submittals.find((x) => x.projectId === project.id && x.status === 'Submitted')
  if (sub) {
    const source = { kind: 'submittal' as const, id: sub.id, label: `SUB-${String(sub.seq).padStart(3, '0')} Rev ${sub.revision} ${sub.title}` }
    const when = sub.submittedAt ?? at(-5, 14)
    const tr = buildTransmittalDraft(db, project.id, pm, source, when.slice(0, 10))
    const trDoc = addGeneratedDocument(db, project.id, tr, source, sub.preparedById, when)
    fileInDb(db, trDoc.id, sub.preparedById, when)
  }

  const coSource = rfi ? { kind: 'rfi' as const, id: rfi.id, label: `RFI-${String(rfi.seq).padStart(2, '0')} ${rfi.subject}` } : null
  const co = buildChangeOrderDraft(db, project.id, pm, coSource, shiftISO(today, -2))
  co.title = `Rack power revisions per ${co.rfiRef || 'RFI'}`
  co.narrative = `This change order covers the rack power changes from the ${co.rfiRef || 'RFI'} response. The two new 20A isolated ground circuits land on rack mounted power distribution in each rack in place of the single power strip sold, with sequenced outlets for the amplifiers.`
  co.impact = { schedule: false, equipment: true, services: true, other: false }
  co.reason = 'scopeChange'
  co.equipment = [
    { manufacturer: 'Middle Atlantic', model: 'PD-815SC-NS', description: 'Rackmount power strip, as sold', qty: -2, unitCost: 86.52, margin: 0.2, notes: 'Credit' },
    { manufacturer: 'Middle Atlantic', model: 'RLNK-920R', description: 'Sequenced rack power, 20A, one per rack', qty: 2, unitCost: 612.4, margin: 0.2, notes: '' },
    { manufacturer: 'Middle Atlantic', model: 'PD-920R-PL', description: 'Rack power strip, 20A, rear rail', qty: 2, unitCost: 142.18, margin: 0.2, notes: '' },
  ]
  co.services = co.services.map((s) => (s.model === 'INSTALL TECH' ? { ...s, qty: 4 } : s.model === 'ENG' ? { ...s, qty: 2 } : s))
  addGeneratedDocument(db, project.id, co, null, pm, at(-2, 16))
}
