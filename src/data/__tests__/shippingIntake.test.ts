import {
  extractEta,
  extractShipmentFields,
  getReceivingSheet,
  getSampleEmails,
  ingestForwardedEmail,
  listEmailReviewQueue,
  logReceivingIssue,
  parseEmailDate,
  parseForwardedEmail,
  previewForwardedEmail,
  receiveShipment,
  refreshTracking,
  signInAs,
} from '../api'
import { read, resetDemo } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'

const VENDORS = ['Northline AV Supply', 'Crestview Distribution', 'Summit Pro Audio', 'BroadcastSource Direct', 'Keystone Lighting Supply']
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='

async function samples() {
  const list = await getSampleEmails()
  return Object.fromEntries(list.map((s) => [s.key, s.raw])) as Record<'ups' | 'fedex' | 'freight', string>
}

describe('email extraction rules', () => {
  beforeEach(() => resetDemo())

  it('reads the UPS sample: PO, vendor, spaced 1Z tracking, ship date and ETA', async () => {
    const { ups } = await samples()
    const po = read().purchaseOrders.find((p) => p.number === 'PO-4601')!
    const x = previewForwardedEmail(ups, VENDORS).extracted
    expect(x).toEqual({
      poNumber: 'PO-4601',
      vendor: 'Northline AV Supply',
      carrier: 'UPS',
      trackingNumber: '1Z8F4W290344712209',
      shipDate: todayISO(),
      eta: [shiftISO(todayISO(), 4), shiftISO(po.neededBy, -2)].sort()[0],
    })
  })

  it('reads the FedEx sample: "purchase order 4602", 12 digit tracking and the new ETA, not the original', async () => {
    const { fedex } = await samples()
    const po = read().purchaseOrders.find((p) => p.number === 'PO-4602')!
    const x = previewForwardedEmail(fedex, VENDORS).extracted
    expect(x.poNumber).toBe('PO-4602')
    expect(x.vendor).toBe('Crestview Distribution')
    expect(x.carrier).toBe('FedEx')
    expect(x.trackingNumber).toBe('774930218846')
    expect(x.shipDate).toBe(shiftISO(todayISO(), -1))
    expect(x.eta).toBe(shiftISO(po.neededBy, 4))
  })

  it('reads the freight sample: PRO number, freight carrier, no PO number', async () => {
    const { freight } = await samples()
    const x = previewForwardedEmail(freight, VENDORS).extracted
    expect(x.poNumber).toBeUndefined()
    expect(x.vendor).toBe('Keystone Lighting Supply')
    expect(x.carrier).toBe('Old Dominion')
    expect(x.trackingNumber).toBe('0781244190')
    expect(x.shipDate).toBe(todayISO())
    expect(x.eta).toBe(shiftISO(todayISO(), 5))
  })

  it('pulls the original sender and subject out of a forward', async () => {
    const { ups } = await samples()
    const parsed = parseForwardedEmail(`From: Marcus Bell\nSubject: Fwd: see below\n\n${ups}`)
    expect(parsed.from).toBe('Northline AV Supply <orders@northlineavsupply.example>')
    expect(parsed.subject).toBe('Shipment confirmation for Diversified PO PO-4601')
    expect(parsed.body).not.toMatch(/^Subject:/m)
  })

  it('handles the seeded one line vendor emails too', () => {
    const x = extractShipmentFields(
      { from: 'orders@summitproaudio.example', subject: 'Shipment notification for PO-4512', body: 'Your order PO-4512 has shipped via UPS. Tracking 1Z1586124080735953. Estimated delivery 2026-12-20.' },
      { vendors: VENDORS, receivedOn: '2026-12-12' },
    )
    expect(x).toMatchObject({ poNumber: 'PO-4512', vendor: 'Summit Pro Audio', carrier: 'UPS', trackingNumber: '1Z1586124080735953', eta: '2026-12-20' })
  })

  it('parses common date styles and rolls a yearless January date into next year', () => {
    expect(parseEmailDate('12/17/2026', '2026-12-12')).toBe('2026-12-17')
    expect(parseEmailDate('Wednesday, December 16, 2026', '2026-12-12')).toBe('2026-12-16')
    expect(parseEmailDate('Dec 26', '2026-12-12')).toBe('2026-12-26')
    expect(parseEmailDate('Jan 4th', '2026-12-12')).toBe('2027-01-04')
    expect(parseEmailDate('tomorrow', '2026-12-12')).toBe('2026-12-13')
    expect(extractEta('ETA: TBD', '2026-12-12')).toBeUndefined()
  })
})

describe('forwarded email intake', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('auto matches by PO number and puts the shipment in transit', async () => {
    const { ups } = await samples()
    const res = await ingestForwardedEmail(ups)
    expect(res.poNumber).toBe('PO-4601')
    expect(res.email.reviewStatus).toBe('matched')
    expect(res.shipment).toMatchObject({ status: 'In Transit', carrier: 'UPS', trackingNumber: '1Z8F4W290344712209' })
    expect(res.lateNoticeSent).toBe(false)
    const sh = read().shipments.find((s) => s.id === 'sh-4601')!
    expect(sh.sourceEmailId).toBe(res.email.id)
    expect(read().activity.some((a) => a.entityId === 'sh-4601' && a.field === 'trackingNumber')).toBe(true)
  })

  it('sends shipment.late to the PM and lead when the new ETA lands after needed by', async () => {
    const { fedex } = await samples()
    const db = read()
    const project = db.projects.find((p) => p.code === 'HOWATLAN-0021171')!
    const lead = db.projectMembers.find((m) => m.projectId === project.id && m.role === 'lead')!.userId
    const res = await ingestForwardedEmail(fedex)
    expect(res.shipment?.status).toBe('Delayed')
    expect(res.lateNoticeSent).toBe(true)
    const late = read().notifications.filter((n) => n.event === 'shipment.late' && n.title.startsWith('PO-4602'))
    expect(late.map((n) => n.userId).sort()).toEqual([project.pmId, lead].sort())
    expect(late[0].body).toMatch(/after needed by/)
    expect(read().outbox.some((m) => m.event === 'shipment.late' && m.subject.includes('PO-4602'))).toBe(true)
  })

  it('sends an email with no PO number to the review queue with the right PO suggested first', async () => {
    const { freight } = await samples()
    const res = await ingestForwardedEmail(freight)
    expect(res.poNumber).toBeNull()
    expect(res.email.reviewStatus).toBe('needs review')
    const queued = (await listEmailReviewQueue()).find((e) => e.id === res.email.id)!
    const top = read().purchaseOrders.find((p) => p.id === queued.suggestions[0].poId)!
    expect(top.number).toBe('PO-4603')
  })

  it('refuses an empty paste', async () => {
    await expect(ingestForwardedEmail('   ')).rejects.toThrow('Paste an email first')
  })
})

describe('mock tracking refresh', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-andy-egan')
  })

  it('moves a shipment along to delivered and tells the PM it is on site', async () => {
    const { ups } = await samples()
    await ingestForwardedEmail(ups)
    const res = await refreshTracking('sh-4601')
    expect(res.shipment.status).toBe('Delivered')
    expect(res.shipment.deliveredDate).toBe(todayISO())
    expect(read().notifications.some((n) => n.event === 'shipment.delivered' && n.title.startsWith('PO-4601'))).toBe(true)
    await expect(refreshTracking('sh-4601')).rejects.toThrow('Already on site')
  })

  it('slips the ETA on a carrier delay and sends the late notice once', async () => {
    const { ups } = await samples()
    await ingestForwardedEmail(ups)
    const po = read().purchaseOrders.find((p) => p.number === 'PO-4601')!
    const res = await refreshTracking('sh-4601', { delayDays: 30 })
    expect(res.shipment.status).toBe('Delayed')
    expect(res.shipment.eta! > po.neededBy).toBe(true)
    expect(res.lateNoticeSent).toBe(true)
    const again = await refreshTracking('sh-4601', { delayDays: 2 })
    expect(again.lateNoticeSent).toBe(false)
  })

  it('will not track a shipment that has not shipped', async () => {
    await expect(refreshTracking('sh-4602')).rejects.toThrow('No tracking number yet')
  })
})

describe('receiving in the field', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
    const { ups } = await samples()
    await ingestForwardedEmail(ups)
    await refreshTracking('sh-4601')
  })

  it('updates received qty and marks the shipment received when complete', async () => {
    const sheet = (await getReceivingSheet('sh-4601'))!
    const res = await receiveShipment('sh-4601', { lines: sheet.lines.map((l) => ({ lineId: l.id, qty: l.remaining })), packingSlip: { name: 'Slip', url: PHOTO } })
    expect(res.problems).toEqual([])
    expect(res.shipment.status).toBe('Received')
    const lines = read().poLines.filter((l) => l.poId === 'po-4601')
    expect(lines.every((l) => l.receivedQty === l.qty)).toBe(true)
    expect(res.shipment.receipts?.[0].packingSlip?.url).toBe(PHOTO)
  })

  it('keeps a short or damaged delivery open and reports each problem', async () => {
    const sheet = (await getReceivingSheet('sh-4601'))!
    const [nvx, display] = sheet.lines
    const res = await receiveShipment('sh-4601', {
      lines: [
        { lineId: nvx.id, qty: nvx.qty - 2 },
        { lineId: display.id, qty: display.qty - 1, damaged: 1 },
      ],
    })
    expect(res.shipment.status).toBe('Delivered')
    expect(res.received).toBe(nvx.qty - 2 + display.qty - 1)
    expect(res.problems).toEqual([
      expect.objectContaining({ lineId: nvx.id, kind: 'shortage', qty: 2 }),
      expect.objectContaining({ lineId: display.id, kind: 'damage', qty: 1 }),
    ])
    expect(read().poLines.find((l) => l.id === nvx.id)!.receivedQty).toBe(nvx.qty - 2)
    expect(read().activity.some((a) => a.action === 'received' && a.newValue === String(nvx.qty - 2))).toBe(true)
  })

  it('logs a shortage as an issue in one tap, with the packing slip attached, only once', async () => {
    const sheet = (await getReceivingSheet('sh-4601'))!
    const [nvx] = sheet.lines
    const res = await receiveShipment('sh-4601', {
      lines: sheet.lines.map((l) => ({ lineId: l.id, qty: l.id === nvx.id ? l.qty - 2 : l.qty })),
      packingSlip: { name: 'Packing slip', url: PHOTO },
    })
    const issue = await logReceivingIssue('sh-4601', res.receipt.id, { lineId: nvx.id, kind: 'shortage' })
    expect(issue.title).toBe(`Short 2 of ${nvx.qty} DM-NVX-363 on PO-4601`)
    expect(issue).toMatchObject({ priority: 'High', tags: ['shipping', 'shortage'] })
    expect(issue.assigneeId).toBe(read().projects.find((p) => p.code === 'HOWATLAN-0021171')!.pmId)
    expect(read().attachments.filter((a) => a.issueId === issue.id)).toHaveLength(1)
    const again = await logReceivingIssue('sh-4601', res.receipt.id, { lineId: nvx.id, kind: 'shortage' })
    expect(again.id).toBe(issue.id)
    const after = (await getReceivingSheet('sh-4601'))!
    expect(after.receipts[0].issues).toEqual([{ lineId: nvx.id, kind: 'shortage', issueId: issue.id }])
  })
})
