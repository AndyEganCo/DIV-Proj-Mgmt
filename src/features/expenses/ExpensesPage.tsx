import { Check, Plus, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { ExpenseRow } from '@/data/api'
import type { ExpenseStatus } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { AddExpenseDialog } from './AddExpenseDialog'
import { useDecideExpense, useDeleteExpense, useExpenseApprovals, useMyExpenses, useProjectExpenseTotals, useSubmitExpenses } from './hooks'

type View = 'mine' | 'approvals' | 'projects'

export const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const STATUS_TONE: Record<ExpenseStatus, string> = {
  Draft: 'bg-muted text-muted-foreground',
  Submitted: 'bg-div-orange/15 text-[#a35a00] dark:text-div-orange',
  Approved: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  Rejected: 'bg-div-red/15 text-div-red',
}

function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_TONE[status])}>
      {status === 'Submitted' ? 'Waiting on PM' : status === 'Rejected' ? 'Sent back' : status}
    </span>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="min-w-0 gap-1 px-3 py-3 sm:px-4 sm:py-4">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className="font-display text-lg font-bold tabular-nums text-div-navy sm:text-2xl dark:text-white">{value}</div>
    </Card>
  )
}

function Line({ e, showUser, children }: { e: ExpenseRow; showUser?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      {showUser && <UserAvatar user={e.user} className="size-7 text-[10px]" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold">{e.vendor}</span>
          <span className="text-xs text-muted-foreground">{e.category}</span>
          {e.readFromReceipt && <span className="text-xs text-muted-foreground">· read from receipt</span>}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {showUser && `${e.user?.name}, `}
          {formatDate(e.date, 'EEE, MMM d')}
          {e.project ? ` · ${e.project.code}` : ' · Overhead'}
          {e.miles ? ` · ${e.miles} mi` : ''}
          {e.note && ` · ${e.note}`}
        </div>
        {e.status === 'Rejected' && e.decisionNote && <div className="mt-1 text-xs text-div-red">{e.decisionNote}</div>}
        {children}
      </div>
      <div className="shrink-0 text-right">
        <div className="font-mono text-sm font-semibold tabular-nums">{money(e.amount)}</div>
        <div className="mt-1">
          <ExpenseStatusBadge status={e.status} />
        </div>
      </div>
    </div>
  )
}

function Mine() {
  const { data, isLoading } = useMyExpenses()
  const submit = useSubmitExpenses()
  const remove = useDeleteExpense()
  const [picked, setPicked] = useState<Set<string> | null>(null)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const ready = data.rows.filter((e) => e.status === 'Draft' || e.status === 'Rejected')
  const chosen = picked ?? new Set(ready.map((e) => e.id))
  const rest = data.rows.filter((e) => !ready.includes(e))
  const total = ready.filter((e) => chosen.has(e.id)).reduce((n, e) => n + e.amount, 0)

  async function send() {
    const n = await submit.mutateAsync([...chosen])
    setPicked(null)
    toast.success(`${n} ${n === 1 ? 'expense' : 'expenses'} sent to the PM for approval`)
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Not submitted" value={money(data.totals.draft)} />
        <Stat label="Waiting on PM" value={money(data.totals.pending)} />
        <Stat label="Approved" value={money(data.totals.approved)} />
      </div>
      {ready.length > 0 && (
        <Card className="gap-0 py-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="text-sm font-semibold">Ready to submit</div>
            <Button size="sm" variant="outline" onClick={send} disabled={!chosen.size || submit.isPending}>
              Submit {chosen.size} for {money(total)}
            </Button>
          </div>
          <ul className="divide-y">
            {ready.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                <Checkbox
                  className="mt-1"
                  aria-label={`Include ${e.vendor}`}
                  checked={chosen.has(e.id)}
                  onCheckedChange={(v) => {
                    const n = new Set(chosen)
                    if (v) n.add(e.id)
                    else n.delete(e.id)
                    setPicked(n)
                  }}
                />
                <Line e={e} />
                <Button variant="ghost" size="icon" aria-label={`Delete ${e.vendor}`} onClick={() => remove.mutate(e.id)}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="gap-0 py-0">
        <div className="border-b px-4 py-3 text-sm font-semibold">Submitted</div>
        {rest.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Nothing submitted yet.</p>
        ) : (
          <ul className="divide-y">
            {rest.map((e) => (
              <li key={e.id} className="flex px-4 py-3">
                <Line e={e} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function Approvals() {
  const { data, isLoading } = useExpenseApprovals()
  const decide = useDecideExpense()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  if (!data.length) return <Card className="p-8 text-center text-sm text-muted-foreground">No expenses waiting on you.</Card>
  return (
    <Card className="gap-0 py-0">
      <ul className="divide-y">
        {data.map((e) => (
          <li key={e.id} className="px-4 py-3">
            <Line e={e} showUser>
              {rejecting === e.id ? (
                <form
                  className="mt-2 flex flex-wrap gap-2"
                  onSubmit={async (ev) => {
                    ev.preventDefault()
                    await decide.mutateAsync({ id: e.id, approve: false, note })
                    setRejecting(null)
                    setNote('')
                    toast.success(`Sent back to ${e.user?.name}`)
                  }}
                >
                  <Input
                    autoFocus
                    aria-label="Why"
                    className="h-8 flex-1"
                    value={note}
                    onChange={(ev) => setNote(ev.target.value)}
                    placeholder="Why it is going back"
                  />
                  <Button size="sm" variant="outline" type="submit" disabled={!note.trim()}>
                    Send back
                  </Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setRejecting(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await decide.mutateAsync({ id: e.id, approve: true })
                      toast.success(`Approved ${money(e.amount)} for ${e.user?.name}`)
                    }}
                  >
                    <Check /> Approve
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRejecting(e.id)}>
                    <Undo2 /> Send back
                  </Button>
                </div>
              )}
            </Line>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function ByProject() {
  const { data, isLoading } = useProjectExpenseTotals()
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  return (
    <Card className="gap-0 overflow-x-auto py-0">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">Project</th>
            <th className="px-4 py-2.5 text-right font-medium">Approved</th>
            <th className="px-4 py-2.5 text-right font-medium">Waiting</th>
            <th className="px-4 py-2.5 font-medium">Biggest categories</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {data.map((s) => (
            <tr key={s.project.id}>
              <td className="px-4 py-2.5">
                <span className="font-mono text-xs text-muted-foreground">{s.project.code}</span> {s.project.name}
              </td>
              <td className="px-4 py-2.5 text-right font-mono tabular-nums">{money(s.totals.approved)}</td>
              <td className="px-4 py-2.5 text-right font-mono tabular-nums">{money(s.totals.pending)}</td>
              <td className="px-4 py-2.5 text-xs text-muted-foreground">
                {s.totals.byCategory
                  .slice(0, 3)
                  .map((c) => `${c.category} ${money(c.amount)}`)
                  .join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/** /expenses: my travel and expenses, PM approvals, and spend per project */
export function ExpensesPage() {
  const [params, setParams] = useSearchParams()
  const view = (params.get('view') as View) || 'mine'
  const { data: approvals = [] } = useExpenseApprovals()
  const [adding, setAdding] = useState(false)
  const tabs: { key: View; label: string }[] = [
    { key: 'mine', label: 'Mine' },
    { key: 'approvals', label: approvals.length ? `To approve (${approvals.length})` : 'To approve' },
    { key: 'projects', label: 'By project' },
  ]
  return (
    <div>
      <PageHeader
        title="Travel and expenses"
        description="Log receipts and miles against the job. PMs approve, and spend rolls up per project."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add expense
          </Button>
        }
      />
      <div className="mb-4 inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Expense views">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={view === t.key}
            onClick={() => setParams(t.key === 'mine' ? {} : { view: t.key }, { replace: true })}
            className={cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground', view === t.key && 'bg-secondary text-foreground')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {view === 'mine' && <Mine />}
      {view === 'approvals' && <Approvals />}
      {view === 'projects' && <ByProject />}
      <AddExpenseDialog open={adding} onOpenChange={setAdding} />
    </div>
  )
}
