import { shiftISO } from '@/lib/dates'
import { addGeneratedDocument, buildChangeOrderDraft, buildRfiDraft, buildTransmittalDraft, fileInDb } from '../api/docgen'
import type { DemoDatabase } from '../types'

/**
 * Generated Div documents on the flagship project (fixed values, no random
 * calls): the RFI form for an answered register RFI, a transmittal for a
 * submitted submittal, and the CO in review in the Div template.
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

  // The CO in internal review, laid out in the Div template for the director to read
  const co = db.changeOrders.find((x) => x.projectId === project.id && x.status === 'review')
  if (co) {
    const source = { kind: 'changeOrder' as const, id: co.id, label: `${co.number} ${co.title}` }
    addGeneratedDocument(db, project.id, buildChangeOrderDraft(db, project.id, pm, source, shiftISO(today, -2)), source, co.requestedById, at(-2, 16))
  }
}
