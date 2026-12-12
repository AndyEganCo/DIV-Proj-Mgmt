import { pinToday } from '@/lib/dates'
import {
  canApproveExpense,
  createExpense,
  decideExpense,
  expenseTotals,
  listExpenseApprovals,
  listMyExpenses,
  mileageAmount,
  readReceipt,
  signInAs,
  submitExpenses,
  validateExpense,
} from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'
const base = {
  projectId: 'p-p-1042',
  date: TODAY,
  category: 'Meals' as const,
  vendor: 'Waffle House',
  amount: 12.5,
  miles: null,
  note: '',
  receiptUrl: null,
}

describe('travel and expenses', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-wes-harlan')
  })
  afterEach(() => pinToday(null))

  it('validates and prices mileage', () => {
    expect(mileageAmount(100)).toBe(70)
    expect(validateExpense({ ...base, amount: 0 })).toContain('Enter an amount')
    expect(validateExpense({ ...base, category: 'Mileage', amount: 0, miles: null })).toContain('Enter the miles driven')
    expect(validateExpense({ ...base, date: '2026-12-20' })).toContain('Date cannot be in the future')
    expect(validateExpense(base)).toEqual([])
  })

  it('totals by status and category, ignoring rejected', () => {
    const t = expenseTotals([
      { amount: 10, status: 'Approved', category: 'Meals' },
      { amount: 5, status: 'Submitted', category: 'Meals' },
      { amount: 100, status: 'Rejected', category: 'Hotel' },
      { amount: 2, status: 'Draft', category: 'Parking and tolls' },
    ])
    expect(t).toEqual({ approved: 10, pending: 5, draft: 2, byCategory: [{ category: 'Meals', amount: 15 }] })
  })

  it('only the PM, a director or an admin approves, never your own', () => {
    const db = read()
    const e = { projectId: 'p-p-1042', userId: 'u-wes-harlan' }
    expect(canApproveExpense(db, db.users.find((u) => u.id === 'u-marcus-bell')!, e)).toBe(true)
    expect(canApproveExpense(db, db.users.find((u) => u.id === 'u-luis-ortega')!, e)).toBe(false)
    expect(canApproveExpense(db, db.users.find((u) => u.id === 'u-dana-whitfield')!, e)).toBe(true)
    expect(canApproveExpense(db, db.users.find((u) => u.id === 'u-wes-harlan')!, e)).toBe(false)
  })

  it('submits drafts to the PM, who approves or sends back with a reason', async () => {
    const mine = await listMyExpenses()
    const drafts = mine.rows.filter((e) => e.status === 'Draft').map((e) => e.id)
    expect(drafts.length).toBe(2)
    const made = await createExpense({ ...base, category: 'Mileage', miles: 50, vendor: '' })
    expect(made).toMatchObject({ amount: 35, vendor: 'Mileage', status: 'Draft' })
    expect(await submitExpenses([...drafts, made.id])).toBe(3)
    expect(read().notifications.some((n) => n.userId === 'u-marcus-bell' && n.event === 'expense.submitted' && n.title.includes('3 expenses'))).toBe(
      true,
    )

    await signInAs('u-marcus-bell')
    const queue = await listExpenseApprovals()
    expect(queue.map((e) => e.id)).toEqual(expect.arrayContaining([made.id]))
    await expect(decideExpense(made.id, false)).rejects.toThrow('Say why')
    await decideExpense(made.id, false, 'Use the company truck')
    await decideExpense(drafts[0], true)
    const after = read().expenses
    expect(after.find((e) => e.id === made.id)).toMatchObject({ status: 'Rejected', decisionNote: 'Use the company truck' })
    expect(after.find((e) => e.id === drafts[0])!.status).toBe('Approved')
    expect(read().notifications.some((n) => n.userId === 'u-wes-harlan' && n.event === 'expense.rejected')).toBe(true)
  })

  it('reads the same receipt the same way', async () => {
    const a = await readReceipt('receipt-1.jpg')
    const b = await readReceipt('receipt-1.jpg')
    expect(a).toEqual(b)
    expect(a.amount).toBeGreaterThan(0)
  })
})
