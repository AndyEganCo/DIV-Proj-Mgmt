import { bareAddress, htmlToText, poNumbersIn, projectNumberIn, safeFileName, samePoNumber, surePoNumbers, trackingNumbersIn, vendorIn } from '../../../supabase/functions/inbound-email/extract.ts'
import { addTracking, savePurchaseOrder, signInAs, viewEmail, type ProjectEmail } from '../api'
import { resetDemo } from '../store'

describe('reading forwarded vendor emails', () => {
  it('finds the project number in the subject', () => {
    expect(projectNumberIn('FW: Shipment notice for howatlan-0020648 PO 4501')).toBe('HOWATLAN-0020648')
    expect(projectNumberIn('FW: Your order has shipped')).toBeNull()
  })

  it('finds parcel tracking numbers, once each', () => {
    const text = `Your order shipped via UPS: 1Z 999 AA1 01 2345 6784.
      USPS 9400 1000 0000 0000 0000 00 and again 9400100000000000000000.
      FedEx tracking number: 7749 3021 8846. Call us at 800 555 1234 5678.`
    expect(trackingNumbersIn(text)).toEqual([
      { number: '1Z999AA10123456784', carrier: 'UPS' },
      { number: '9400100000000000000000', carrier: 'USPS' },
      { number: '774930218846', carrier: 'FedEx' },
    ])
  })

  it('does not take order or phone numbers for FedEx tracking', () => {
    expect(trackingNumbersIn('Order 123456789012 placed. Phone 404 555 1212')).toEqual([])
  })

  it('finds PO numbers written several ways', () => {
    expect(poNumbersIn('Re: PO# 0012345 and P.O. Number: PO-0099887, purchase order 4501')).toEqual(['0012345', 'PO-0099887', '4501'])
    expect(poNumbersIn('Please post this photo')).toEqual([])
    expect(poNumbersIn('Subject: Re: SMF cards\n\nPO-000333267\n\nThank you')).toEqual(['PO-000333267'])
  })

  it('adds by itself only PO numbers written as PO-0012345', () => {
    expect(surePoNumbers('PO-000333267, PO# 0012345, purchase order 4501, PO-12')).toEqual(['PO-000333267'])
  })

  it('reads the vendor from the first outside sender in the chain', () => {
    const chain = 'From: Pat Lee <pat.lee@onediversified.com>\nSent: today\n\nFrom: Sam Ortiz <sortiz@northwind-audio.com>\nDate: Thursday\nFrom: Kim <kim@shure.com>'
    expect(vendorIn(chain)).toBe('Northwind-audio')
    expect(vendorIn('From: Pat <pat@gmail.com>\nFrom: Ana <ana@mail.contoso.co.uk>')).toBe('Contoso')
    expect(vendorIn('From: Pat <pat@onediversified.com>')).toBeNull()
    expect(vendorIn('From: Pat <pat@onediversified.com>\nTo: Acme Sales <sales@acmelight.com>; Ana <ana@onediversified.com>\nSubject: PO-0012345')).toBe('Acmelight')
    expect(vendorIn('From: Pat <pat@onediversified.com>\nTo: Sales <s@acmelight.com>\nFrom: Bo <bo@yamaha.com>')).toBe('Yamaha')
  })

  it('matches PO numbers without the prefix or leading zeros', () => {
    expect(samePoNumber('0012345', 'PO-0012345')).toBe(true)
    expect(samePoNumber('po 12345', 'PO-0012345')).toBe(true)
    expect(samePoNumber('12346', 'PO-0012345')).toBe(false)
  })

  it('turns HTML into text and cleans names and addresses', () => {
    expect(htmlToText('<style>p{}</style><p>Shipped&nbsp;today</p><p>ETA Fri &amp; Sat</p>')).toBe('Shipped today\nETA Fri & Sat')
    expect(bareAddress('Pat Moore <Pat.Moore@OneDiversified.com>')).toBe('pat.moore@onediversified.com')
    expect(safeFileName('../../Packing slip #4.pdf')).toBe('Packing_slip_4.pdf')
  })
})

describe('tracking suggestions from a forwarded email', () => {
  const email = (found: ProjectEmail['found']): ProjectEmail => ({
    id: 'e1',
    project_id: 'p-p-1042',
    project_ref: null,
    sender_id: null,
    from_address: 'pm@onediversified.com',
    from_name: 'Pat',
    subject: 'FW: shipped',
    body_text: '',
    received_at: '2026-12-15T10:00:00Z',
    found,
    attachments: [],
    status: 'new',
    handled_by: null,
    handled_at: null,
  })

  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('points a new tracking number at the PO the email names', async () => {
    const po = await savePurchaseOrder('p-p-1042', { number: 'PO-0077001', vendor: 'Shure', status: 'Open order', orderedAt: '', neededBy: '', notes: '', lines: [] })
    const v = viewEmail(email({ tracking: [{ number: '1Z999AA10123456784', carrier: 'UPS' }], poNumbers: ['77001'] }), 'p-p-1042')
    expect(v.matchedPos).toEqual([{ id: po.id, number: 'PO-0077001' }])
    expect(v.suggestions[0]).toMatchObject({ poId: po.id, poNumber: 'PO-0077001', onPo: null })

    await addTracking(po.id, { trackingNumber: '1Z999AA10123456784', carrier: 'UPS', status: 'Shipped', shipDate: '', eta: '', deliveredDate: '', lineIds: [], note: '' })
    expect(viewEmail(email({ tracking: [{ number: '1Z999AA10123456784', carrier: 'UPS' }], poNumbers: ['77001'] }), 'p-p-1042').suggestions[0].onPo).toBe('PO-0077001')
  })

  it('leaves the PO to the person when the email names none on the project', () => {
    const v = viewEmail(email({ tracking: [{ number: '774930218846', carrier: 'FedEx' }], poNumbers: ['99999'] }), 'p-p-1042')
    expect(v.matchedPos).toEqual([])
    expect(v.suggestions[0]).toMatchObject({ poId: null, onPo: null })
  })
})
