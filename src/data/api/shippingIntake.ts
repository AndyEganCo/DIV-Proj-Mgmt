import { format, parseISO } from 'date-fns'
import { latency, newId, read, write } from '../store'
import type { Id, InboundEmail, Shipment } from '../types'
import { shiftISO, todayISO } from '@/lib/dates'
import { extractShipmentFields, parseForwardedEmail, type ExtractedFields } from './emailExtract'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { applyEmailToPo, isArrived, logShipment, logShipmentChanges, notifyIfNewlyLate, projectLeads, shipmentLateness } from './shipping'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Forwarded email intake. In production a shared M365 mailbox (shipping@)
 * receives vendor and carrier emails and a Graph webhook hands each one to
 * ingestForwardedEmail. In the demo a person pastes the email instead.
 */

export const SHIPPING_MAILBOX = 'shipping@onediversified.example'

export interface SampleEmail {
  key: 'ups' | 'fedex' | 'freight'
  label: string
  hint: string
  raw: string
}

const long = (d: string) => format(parseISO(d), 'EEEE, MMMM d, yyyy')
const short = (d: string) => format(parseISO(d), 'MMM d')
const slash = (d: string) => format(parseISO(d), 'MM/dd/yyyy')
const header = (d: string, time: string) => `${format(parseISO(d), 'EEE, MMM d, yyyy')} at ${time}`

/**
 * Three canned emails to paste during the demo, written against the Harbor
 * Point POs in the seed. UPS ships on time, FedEx slips past the needed by
 * date, and the freight pickup has no PO number so it lands in review.
 */
export async function getSampleEmails(): Promise<SampleEmail[]> {
  await latency()
  const db = read()
  const today = todayISO()
  const po = (n: string) => db.purchaseOrders.find((p) => p.number === n)
  const ups = po('PO-4601')
  const fedex = po('PO-4602')
  const pm = (id?: Id) => db.users.find((u) => u.id === db.projects.find((p) => p.id === id)?.pmId)?.name ?? 'Marcus Bell'
  const first = (name: string) => name.split(' ')[0]
  const upsEta = ups ? [shiftISO(today, 4), shiftISO(ups.neededBy, -2)].sort()[0] : shiftISO(today, 4)
  const fedexEta = fedex ? shiftISO(fedex.neededBy, 4) : shiftISO(today, 14)

  return [
    {
      key: 'ups',
      label: 'UPS ship notice',
      hint: 'Matches by PO number and ships on time',
      raw: `---------- Forwarded message ---------
From: Northline AV Supply <orders@northlineavsupply.example>
Date: ${header(today, '9:14 AM')}
Subject: Shipment confirmation for Diversified PO ${ups?.number ?? 'PO-4601'}
To: ${pm(ups?.projectId)}

Hi ${first(pm(ups?.projectId))},

Your order has shipped. Details below.

Customer PO: ${ups?.number ?? 'PO-4601'}
Sales order: SO-778341
Ship date: ${slash(today)}
Carrier: UPS Ground
Tracking number: 1Z 8F4 W29 03 4471 2209
Estimated delivery: ${long(upsEta)}

Ship to: Harbor Point Community Church, 800 Harbor Point Rd, Nashville, TN
6 x Crestron DM-NVX-363
4 x Samsung MX-55

Thank you,
Northline AV Supply order desk`,
    },
    {
      key: 'fedex',
      label: 'FedEx delay',
      hint: 'Lands after the needed by date and sends a late notice',
      raw: `---------- Forwarded message ---------
From: Crestview Distribution Shipping <shipping@crestviewdistribution.example>
Date: ${header(today, '11:42 AM')}
Subject: Delivery exception on purchase order ${fedex?.number.replace('PO-', '') ?? '4602'}
To: ${pm(fedex?.projectId)}

Hello,

Your shipment for purchase order ${fedex?.number.replace('PO-', '') ?? '4602'} is delayed. FedEx reported a weather hold at the Memphis hub.

Shipped: ${short(shiftISO(today, -1))}
FedEx Priority tracking: 7749 3021 8846
Original estimated delivery: ${short(shiftISO(today, 2))}
New estimated delivery: ${short(fedexEta)}

We are sorry for the trouble. Reply to this email if you need us to expedite a replacement.

Crestview Distribution`,
    },
    {
      key: 'freight',
      label: 'Freight pickup',
      hint: 'No PO number, so it goes to the review queue',
      raw: `---------- Forwarded message ---------
From: Keystone Lighting Supply Logistics <logistics@keystonelightingsupply.example>
Date: ${header(today, '2:05 PM')}
Subject: BOL 55120 pickup confirmed, Harbor Point lighting
To: Wes Harlan

3 pallets picked up today for the Harbor Point Church lighting package.

Carrier: Old Dominion Freight Line
PRO# 0781-244-190
Pickup date: ${slash(today)}
Delivery appointment: ${slash(shiftISO(today, 5))}, liftgate and call ahead required

Keystone Lighting Supply`,
    },
  ]
}

/** Extraction preview for the paste box. Pure, so the UI can show it as someone types. */
export function previewForwardedEmail(raw: string, vendors: string[], receivedOn = todayISO()) {
  const parsed = parseForwardedEmail(raw)
  return { ...parsed, extracted: extractShipmentFields(parsed, { vendors, receivedOn }) }
}

export interface IngestResult {
  email: InboundEmail
  /** Set when the PO number matched and the shipment was updated */
  poNumber: string | null
  shipment: Shipment | null
  lateNoticeSent: boolean
}

/**
 * Take in one forwarded email: extract the fields, and when the PO number
 * matches a PO, update its shipment straight away. Anything else goes to the
 * review queue with suggested POs.
 */
export async function ingestForwardedEmail(raw: string): Promise<IngestResult> {
  await latency()
  const me = requireCurrentUser()
  if (!raw.trim()) throw new Error('Paste an email first')
  return write((db) => {
    const vendors = [...new Set(db.purchaseOrders.map((p) => p.vendor))]
    const parsed = parseForwardedEmail(raw)
    const extracted: ExtractedFields = extractShipmentFields(parsed, { vendors, receivedOn: todayISO() })
    const email: InboundEmail = {
      id: newId('em'),
      from: parsed.from || SHIPPING_MAILBOX,
      subject: parsed.subject || '(no subject)',
      body: parsed.body,
      receivedAt: new Date().toISOString(),
      extracted,
      matchedPoId: null,
      reviewStatus: 'needs review',
    }
    db.inboundEmails.push(email)
    const po = extracted.poNumber ? db.purchaseOrders.find((p) => p.number === extracted.poNumber) : undefined
    if (!po) return { email, poNumber: null, shipment: null, lateNoticeSent: false }
    const notices = db.notifications.length
    const shipment = applyEmailToPo(db, me.id, email, po)
    return { email, poNumber: po.number, shipment, lateNoticeSent: db.notifications.length > notices }
  })
}

// ---------- Mock tracking refresh ----------

export interface TrackingRefresh {
  shipment: Shipment
  /** What changed, for a toast */
  summary: string
  lateNoticeSent: boolean
}

/**
 * Mock of polling the carrier API. Each refresh moves the shipment one step
 * along: Shipped to In Transit, Delayed back to In Transit, In Transit to
 * Delivered. With delayDays the carrier reports an exception instead and the
 * ETA slips, which sends shipment.late when it now lands after the needed by date.
 */
export async function refreshTracking(shipmentId: Id, opts: { delayDays?: number } = {}): Promise<TrackingRefresh> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const s = db.shipments.find((x) => x.id === shipmentId)
    if (!s) throw new Error('Shipment not found')
    if (!s.trackingNumber) throw new Error('No tracking number yet')
    if (isArrived(s.status)) throw new Error('Already on site')
    const po = db.purchaseOrders.find((p) => p.id === s.poId)!
    const today = todayISO()
    const before = { ...s }
    const wasLate = shipmentLateness(before, po.neededBy, today).late
    let summary: string

    if (opts.delayDays) {
      s.status = 'Delayed'
      s.eta = shiftISO(s.eta && s.eta > today ? s.eta : today, opts.delayDays)
      summary = `${s.carrier} reports a delay. New ETA ${short(s.eta)}.`
    } else if (s.status === 'Shipped' || s.status === 'Ordered') {
      s.status = 'In Transit'
      s.eta ??= shiftISO(today, 3)
      summary = `In transit. ETA ${short(s.eta)}.`
    } else if (s.status === 'Delayed') {
      s.status = 'In Transit'
      summary = `Moving again. ETA ${s.eta ? short(s.eta) : 'pending'}.`
    } else {
      s.status = 'Delivered'
      s.deliveredDate = today
      s.eta = today
      summary = 'Delivered to the job site. Ready to check in.'
    }

    const nowIso = new Date().toISOString()
    logShipment(db, s, po, me.id, 'tracking refreshed', nowIso)
    logShipmentChanges(db, before, s, po, me.id, nowIso)
    const lateNoticeSent = notifyIfNewlyLate(db, s, po, me.id, wasLate)
    if (s.status === 'Delivered') {
      const project = db.projects.find((p) => p.id === po.projectId)!
      notify(db, {
        event: 'shipment.delivered',
        recipientIds: [project.pmId, ...projectLeads(db, po.projectId)],
        actorId: me.id,
        title: `${po.number} delivered to ${project.name}`,
        body: `${s.carrier} ${s.trackingNumber} is on site. Check it in against the packing slip.`,
        link: `/projects/${projectRefOf(po.projectId)}/shipping`,
        projectId: po.projectId,
      })
    }
    return { shipment: { ...s }, summary, lateNoticeSent }
  })
}
