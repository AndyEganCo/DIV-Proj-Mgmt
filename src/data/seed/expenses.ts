import { shiftISO } from '@/lib/dates'
import type { DemoDatabase, Expense, ExpenseCategory, ExpenseStatus } from '../types'

const MILEAGE_RATE = 0.7

type Row = [
  user: string,
  code: string | null,
  dayOffset: number,
  category: ExpenseCategory,
  vendor: string,
  amount: number,
  status: ExpenseStatus,
  note: string,
  miles?: number,
]

/** A few weeks of field travel. Fixed values so nothing shifts the random stream. */
const ROWS: Row[] = [
  ['u-wes-harlan', 'P-1042', -1, 'Hotel', 'Hampton Inn Kennesaw', 412.56, 'Draft', 'Three nights, rack install week'],
  ['u-wes-harlan', 'P-1042', -1, 'Meals', 'Waffle House', 18.4, 'Draft', 'Crew breakfast'],
  ['u-wes-harlan', 'P-1042', -2, 'Mileage', 'Shop to site and back', 0, 'Submitted', 'Warehouse run for rack hardware', 86],
  ['u-wes-harlan', 'P-1042', -3, 'Materials', 'Home Depot', 64.12, 'Submitted', 'Unistrut and anchors for the balcony'],
  ['u-luis-ortega', 'P-1042', -2, 'Per diem', 'GSA per diem', 236, 'Submitted', 'Four days at the Atlanta rate'],
  ['u-luis-ortega', 'P-1042', -4, 'Parking and tolls', 'Peach Pass', 22.5, 'Submitted', ''],
  ['u-sam-rivera', 'P-1042', -6, 'Airfare', 'Delta', 384.2, 'Approved', 'Site walk for IFC Rev 2'],
  ['u-sam-rivera', 'P-1042', -6, 'Rental car', 'Enterprise', 156.88, 'Approved', ''],
  ['u-wes-harlan', 'P-1042', -9, 'Hotel', 'Hampton Inn Kennesaw', 275.04, 'Approved', 'Two nights, cable pull'],
  ['u-ryan-feld', 'P-1057', -5, 'Airfare', 'Southwest', 298.4, 'Submitted', 'Commissioning trip'],
  ['u-ryan-feld', 'P-1057', -5, 'Hotel', 'Courtyard Riverside', 538.11, 'Submitted', 'Three nights'],
  ['u-tasha-king', 'P-1078', -3, 'Mileage', 'Site visit', 0, 'Approved', 'Lakeside to shop', 142],
  ['u-tasha-king', 'P-1078', -8, 'Materials', 'Grainger', 129.77, 'Rejected', 'Should have been on the PO'],
  ['u-jordan-pike', null, -12, 'Airfare', 'Delta', 412.3, 'Approved', 'Q-SYS Level 2 training'],
]

export function seedExpenses(db: DemoDatabase, today: string) {
  ROWS.forEach(([userId, code, dayOffset, category, vendor, amount, status, note, miles], i) => {
    if (!db.users.some((u) => u.id === userId)) return
    const project = code ? db.projects.find((p) => p.code === code) : null
    if (code && !project) return
    const date = shiftISO(today, dayOffset)
    const submitted = status !== 'Draft' ? `${shiftISO(date, 1)}T21:00:00.000Z` : null
    const decided = status === 'Approved' || status === 'Rejected'
    const e: Expense = {
      id: `ex-${i + 1}`,
      userId,
      projectId: project?.id ?? null,
      date,
      category,
      vendor,
      amount: category === 'Mileage' && miles ? Math.round(miles * MILEAGE_RATE * 100) / 100 : amount,
      miles: miles ?? null,
      note,
      receiptUrl: null,
      readFromReceipt: category !== 'Mileage' && category !== 'Per diem',
      status,
      submittedAt: submitted,
      decidedById: decided ? (project?.pmId ?? 'u-dana-whitfield') : null,
      decidedAt: decided ? `${shiftISO(date, 2)}T15:00:00.000Z` : null,
      decisionNote: status === 'Rejected' ? 'Order this on the project PO so it bills to the job' : '',
      createdAt: `${date}T20:00:00.000Z`,
    }
    db.expenses.push(e)
  })
}
