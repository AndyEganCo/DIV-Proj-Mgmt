import { shiftISO } from '@/lib/dates'
import { addGeneratedDocument, buildChangeOrderDraft, buildRfiDraft, buildTransmittalDraft, fileInDb } from '../api/docgen'
import type { DemoDatabase } from '../types'

/**
 * Generated Div documents on the flagship project (fixed values, no random
 * calls): a filed RFI with the GC's answer, a filed transmittal for the IFC
 * set, and a change order draft waiting for review.
 */
export function seedGeneratedDocuments(db: DemoDatabase, today: string) {
  const project = db.projects.find((p) => p.code === 'P-1042')
  if (!project) return
  const pm = project.pmId
  const at = (offset: number, hour: number) => `${shiftISO(today, offset)}T${String(hour).padStart(2, '0')}:30:00.000Z`

  const rfi = buildRfiDraft(db, project.id, pm, null, shiftISO(today, -12))
  rfi.title = 'Rack power distribution'
  rfi.items = [
    {
      question: 'The equipment list shows the FOH rack DC power distribution as PD-DC-xxx with no model number. We propose the PD-DC-125R in each rack. Please confirm it meets the design intent.',
      proposal: '(1) PD-DC-125R per rack, 4 racks total',
      reference: 'Spec 274116, equipment list, sheet AV-601',
    },
    {
      question: 'No power distribution is listed for the broadcast desk racks. We propose a 15A rackmount power strip in each, fed from the AV panel receptacle. Please confirm this is acceptable.',
      proposal: '(1) PD-815SC-NS per desk rack',
      reference: 'Sheet AV-702',
    },
  ]
  rfi.response = 'Confirmed for both items. Proceed with the proposed models and include the change on the next change order.'
  rfi.responseBy = 'Carla Mendes, BrightBuild Construction'
  rfi.responseDate = shiftISO(today, -9)
  const rfiDoc = addGeneratedDocument(db, project.id, rfi, null, pm, at(-12, 14))
  fileInDb(db, rfiDoc.id, pm, at(-12, 15))

  const t = db.transmittals.find((x) => x.documentId === `d-${project.code.toLowerCase()}-dwg`)
  if (t) {
    const tr = buildTransmittalDraft(db, project.id, pm, { kind: 'transmittal', id: t.id, label: 'IFC Rev 1' }, t.sentAt.slice(0, 10))
    const trDoc = addGeneratedDocument(db, project.id, tr, { kind: 'transmittal', id: t.id, label: 'IFC Rev 1' }, pm, t.sentAt)
    fileInDb(db, trDoc.id, pm, t.sentAt)
  }

  const co = buildChangeOrderDraft(db, project.id, pm, null, shiftISO(today, -2))
  co.title = 'Rack power distribution revisions per RFI-01'
  co.rfiRef = 'RFI-01'
  co.narrative =
    'This change order covers the rack power distribution changes per the RFI-01 response. Each FOH rack gets a PD-DC-125R in place of the PD-DC-xxx sold with no model number, and each broadcast desk rack gets a PD-815SC-NS fed from the AV panel receptacle.'
  co.impact = { schedule: false, equipment: true, services: true, other: false }
  co.reason = 'scopeChange'
  co.equipment = [
    { manufacturer: 'Middle Atlantic', model: 'PD-DC-xxx', description: 'DC power distribution (FOH racks)', qty: -4, unitCost: 364.78, margin: 0.2, notes: 'Credit, sold with no model number' },
    { manufacturer: 'Middle Atlantic', model: 'PD-DC-125R', description: 'DC power distribution, 5V to 24V (FOH racks)', qty: 4, unitCost: 455.38, margin: 0.2, notes: '' },
    { manufacturer: 'Middle Atlantic', model: 'PD-815SC-NS', description: 'Rackmount power strip (broadcast desk racks)', qty: 2, unitCost: 86.52, margin: 0.2, notes: '' },
  ]
  co.services = co.services.map((s) => (s.model === 'INSTALL TECH' ? { ...s, qty: 4 } : s.model === 'ENG' ? { ...s, qty: 2 } : s))
  addGeneratedDocument(db, project.id, co, null, pm, at(-2, 16))
}
