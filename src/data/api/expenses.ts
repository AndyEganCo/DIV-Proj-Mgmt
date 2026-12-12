import { now, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Expense, ExpenseCategory, ExpenseStatus, Id, Project, User } from '../types'
import { notify } from './notify'
import { getCurrentUser, requireCurrentUser } from './session'

/**
 * Travel and expense capture. Field staff snap a receipt or log miles against
 * a project, submit, and the project's PM approves. Totals roll up per project.
 * The receipt reader is a mock of the OCR service we will call later.
 */

/** IRS standard mileage rate used for the demo, dollars per mile */
export const MILEAGE_RATE = 0.7

export const mileageAmount = (miles: number) => Math.round(miles * MILEAGE_RATE * 100) / 100

export interface ExpenseInput {
  projectId: Id | null
  date: string
  category: ExpenseCategory
  vendor: string
  amount: number
  miles: number | null
  note: string
  receiptUrl: string | null
  readFromReceipt?: boolean
}

export function validateExpense(e: ExpenseInput): string[] {
  const errs: string[] = []
  if (e.category === 'Mileage') {
    if (!e.miles || e.miles <= 0) errs.push('Enter the miles driven')
  } else if (!(e.amount > 0)) errs.push('Enter an amount')
  if (!e.date) errs.push('Pick a date')
  if (e.date > todayISO()) errs.push('Date cannot be in the future')
  if (e.category !== 'Mileage' && e.category !== 'Per diem' && !e.vendor.trim()) errs.push('Add the vendor')
  return errs
}

/** Who can approve: the project's PM, or a director or admin for anything */
export function canApproveExpense(
  db: Pick<DemoDatabase, 'projects'>,
  user: Pick<User, 'id' | 'title' | 'appRole'> | null,
  e: Pick<Expense, 'projectId' | 'userId'>,
) {
  if (!user || user.id === e.userId) return false
  if (user.appRole === 'admin' || /director/i.test(user.title)) return true
  const project = e.projectId ? db.projects.find((p) => p.id === e.projectId) : null
  return !!project && project.pmId === user.id
}

export interface ExpenseRow extends Expense {
  project: Pick<Project, 'id' | 'code' | 'name'> | null
  user: Pick<User, 'id' | 'name' | 'avatarColor'> | null
}

const row = (db: DemoDatabase, e: Expense): ExpenseRow => {
  const p = e.projectId ? db.projects.find((x) => x.id === e.projectId) : null
  const u = db.users.find((x) => x.id === e.userId)
  return {
    ...e,
    project: p ? { id: p.id, code: p.code, name: p.name } : null,
    user: u ? { id: u.id, name: u.name, avatarColor: u.avatarColor } : null,
  }
}

const byDate = (a: Expense, b: Expense) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)

export interface ExpenseTotals {
  approved: number
  pending: number
  draft: number
  byCategory: { category: ExpenseCategory; amount: number }[]
}

/** Pure, exported for tests. Rejected expenses never count. */
export function expenseTotals(list: Pick<Expense, 'amount' | 'status' | 'category'>[]): ExpenseTotals {
  const sum = (s: ExpenseStatus) => Math.round(list.filter((e) => e.status === s).reduce((n, e) => n + e.amount, 0) * 100) / 100
  const counted = list.filter((e) => e.status === 'Approved' || e.status === 'Submitted')
  const cats = new Map<ExpenseCategory, number>()
  counted.forEach((e) => cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount))
  return {
    approved: sum('Approved'),
    pending: sum('Submitted'),
    draft: sum('Draft'),
    byCategory: [...cats].map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount),
  }
}

export async function listMyExpenses(): Promise<{ rows: ExpenseRow[]; totals: ExpenseTotals }> {
  await latency()
  const db = read()
  const me = getCurrentUser()
  const mine = db.expenses.filter((e) => e.userId === me?.id).sort(byDate)
  return { rows: mine.map((e) => row(db, e)), totals: expenseTotals(mine) }
}

export async function listExpenseApprovals(): Promise<ExpenseRow[]> {
  await latency()
  const db = read()
  const me = getCurrentUser()
  return db.expenses
    .filter((e) => e.status === 'Submitted' && canApproveExpense(db, me, e))
    .sort(byDate)
    .map((e) => row(db, e))
}

export interface ProjectExpenseSummary {
  project: Pick<Project, 'id' | 'code' | 'name'>
  totals: ExpenseTotals
}

/** Approved and pending spend per project, biggest first */
export async function listProjectExpenseTotals(): Promise<ProjectExpenseSummary[]> {
  await latency()
  const db = read()
  return db.projects
    .map((p) => ({ project: { id: p.id, code: p.code, name: p.name }, totals: expenseTotals(db.expenses.filter((e) => e.projectId === p.id)) }))
    .filter((s) => s.totals.approved + s.totals.pending > 0)
    .sort((a, b) => b.totals.approved + b.totals.pending - (a.totals.approved + a.totals.pending))
}

export async function createExpense(input: ExpenseInput): Promise<Expense> {
  await latency()
  const me = requireCurrentUser()
  const errs = validateExpense(input)
  if (errs.length) throw new Error(errs[0])
  return write((db) => {
    const e: Expense = {
      id: newId('ex'),
      userId: me.id,
      ...input,
      vendor: input.vendor.trim() || (input.category === 'Mileage' ? 'Mileage' : input.category),
      amount: input.category === 'Mileage' && input.miles ? mileageAmount(input.miles) : Math.round(input.amount * 100) / 100,
      readFromReceipt: !!input.readFromReceipt,
      status: 'Draft',
      submittedAt: null,
      decidedById: null,
      decidedAt: null,
      decisionNote: '',
      createdAt: now().toISOString(),
    }
    db.expenses.push(e)
    return e
  })
}

export async function deleteExpense(id: Id): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const e = db.expenses.find((x) => x.id === id)
    if (!e || e.userId !== me.id || (e.status !== 'Draft' && e.status !== 'Rejected')) throw new Error('Only your drafts can be deleted')
    db.expenses = db.expenses.filter((x) => x.id !== id)
  })
}

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Submits drafts (and rejected ones, resubmitted). Each project's PM hears once. */
export async function submitExpenses(ids: Id[]): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const at = now().toISOString()
    const list = db.expenses.filter((e) => ids.includes(e.id) && e.userId === me.id && (e.status === 'Draft' || e.status === 'Rejected'))
    list.forEach((e) => {
      e.status = 'Submitted'
      e.submittedAt = at
      e.decidedById = null
      e.decidedAt = null
      e.decisionNote = ''
      db.activity.push({
        id: newId('a'),
        entity: 'expense',
        entityId: e.id,
        projectId: e.projectId,
        actorId: me.id,
        action: 'updated',
        field: 'status',
        oldValue: 'Draft',
        newValue: 'Submitted',
        at,
      })
    })
    const byProject = new Map<Id | null, Expense[]>()
    list.forEach((e) => byProject.set(e.projectId, [...(byProject.get(e.projectId) ?? []), e]))
    byProject.forEach((items, projectId) => {
      const project = projectId ? db.projects.find((p) => p.id === projectId) : null
      const approver = project?.pmId ?? 'u-dana-whitfield'
      const total = items.reduce((n, e) => n + e.amount, 0)
      notify(db, {
        event: 'expense.submitted',
        recipientIds: [approver],
        actorId: me.id,
        title: `${me.name} submitted ${items.length} ${items.length === 1 ? 'expense' : 'expenses'}${project ? ` on ${project.code}` : ''}`,
        body: `${money(total)}: ${items.map((e) => `${e.category} ${money(e.amount)}`).join(', ')}`,
        link: '/expenses?view=approvals',
        projectId,
        at,
      })
    })
    return list.length
  })
}

export async function decideExpense(id: Id, approve: boolean, note = ''): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const e = db.expenses.find((x) => x.id === id)
    if (!e || e.status !== 'Submitted') throw new Error('Nothing to decide')
    if (!canApproveExpense(db, me, e)) throw new Error('You cannot approve this expense')
    if (!approve && !note.trim()) throw new Error('Say why it is rejected')
    const at = now().toISOString()
    const next: ExpenseStatus = approve ? 'Approved' : 'Rejected'
    db.activity.push({
      id: newId('a'),
      entity: 'expense',
      entityId: e.id,
      projectId: e.projectId,
      actorId: me.id,
      action: 'updated',
      field: 'status',
      oldValue: e.status,
      newValue: next,
      at,
    })
    Object.assign(e, { status: next, decidedById: me.id, decidedAt: at, decisionNote: note.trim() })
    notify(db, {
      event: approve ? 'expense.approved' : 'expense.rejected',
      recipientIds: [e.userId],
      actorId: me.id,
      title: `${e.category} ${money(e.amount)} ${approve ? 'approved' : 'sent back'}`,
      body: approve ? `${me.name} approved ${e.vendor} on ${e.date}.` : `${me.name}: ${note.trim()}`,
      link: '/expenses',
      projectId: e.projectId,
      at,
    })
  })
}

export interface ReceiptRead {
  vendor: string
  date: string
  amount: number
  category: ExpenseCategory
}

const SAMPLE_RECEIPTS: Omit<ReceiptRead, 'date'>[] = [
  { vendor: 'Hampton Inn', amount: 189.42, category: 'Hotel' },
  { vendor: 'Home Depot', amount: 47.86, category: 'Materials' },
  { vendor: 'Chick-fil-A', amount: 14.29, category: 'Meals' },
  { vendor: 'Shell', amount: 52.1, category: 'Rental car' },
  { vendor: 'ParkMobile', amount: 18, category: 'Parking and tolls' },
]

/**
 * Mock of the receipt reader (OCR). Picks a realistic result from the file's
 * name so the same photo always reads the same way.
 */
export async function readReceipt(fileName: string): Promise<ReceiptRead> {
  await latency(import.meta.env.MODE === 'test' ? 0 : 900)
  const hash = [...fileName].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
  return { ...SAMPLE_RECEIPTS[hash % SAMPLE_RECEIPTS.length], date: todayISO() }
}
