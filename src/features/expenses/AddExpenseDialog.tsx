import { ScanText } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { MILEAGE_RATE, mileageAmount, validateExpense, type ExpenseInput } from '@/data/api'
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@/data/types'
import { PhotoInput } from '@/features/issue-photos/PhotoInput'
import { useProjects } from '@/features/projects/hooks'
import { todayISO } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { useCreateExpense, useReadReceipt } from './hooks'

/** Quick add from a phone: snap the receipt, check what it read, save */
export function AddExpenseDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        {open && <ExpenseForm onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ExpenseForm({ onDone }: { onDone: () => void }) {
  const { data: mine = [] } = useProjects(true)
  const { data: all = [] } = useProjects(false)
  const create = useCreateExpense()
  const reader = useReadReceipt()
  const [form, setForm] = useState<ExpenseInput>({
    projectId: null,
    date: todayISO(),
    category: 'Meals',
    vendor: '',
    amount: 0,
    miles: null,
    note: '',
    receiptUrl: null,
    readFromReceipt: false,
  })
  const [amountText, setAmountText] = useState('')
  const [tried, setTried] = useState(false)
  const set = <K extends keyof ExpenseInput>(k: K, v: ExpenseInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const mileage = form.category === 'Mileage'
  const errors = validateExpense(form)
  const others = all.filter((p) => !mine.some((m) => m.id === p.id))
  const [projectChoice, setProjectChoice] = useState<string | null>(null)
  const projectId = projectChoice ?? mine[0]?.id ?? ''

  async function onReceipt(url: string, name: string) {
    set('receiptUrl', url)
    const got = await reader.mutateAsync(name)
    setForm((f) => ({ ...f, receiptUrl: url, vendor: got.vendor, date: got.date, category: got.category, amount: got.amount, readFromReceipt: true }))
    setAmountText(got.amount.toFixed(2))
    toast.success(`Read ${got.vendor}, $${got.amount.toFixed(2)}`, { description: 'Check it before you save' })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setTried(true)
    if (errors.length) return
    await create.mutateAsync({ ...form, projectId: projectId || null })
    toast.success('Expense saved as a draft. Submit when the trip is done.')
    onDone()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="font-display">Add an expense</DialogTitle>
        <DialogDescription>
          Snap the receipt and we read the vendor, date and amount. Mileage is paid at ${MILEAGE_RATE.toFixed(2)} a mile.
        </DialogDescription>
      </DialogHeader>

      {!mileage && (
        <div className="grid gap-2 rounded-lg border border-dashed p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <ScanText className="size-4 text-div-blue-deep dark:text-div-blue" aria-hidden /> Receipt
          </div>
          {form.receiptUrl ? (
            <div className="flex items-center gap-3">
              <img src={form.receiptUrl} alt="Receipt" className="size-16 rounded-md border object-cover" />
              {reader.isPending ? (
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner /> Reading the receipt
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">Read from the receipt. Fix anything it got wrong.</span>
              )}
            </div>
          ) : (
            <PhotoInput size="sm" onPhotos={(p) => p[0] && onReceipt(p[0].url, p[0].name)} />
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="ex-cat">Category</Label>
          <NativeSelect id="ex-cat" className="w-full" value={form.category} onChange={(e) => set('category', e.target.value as ExpenseCategory)}>
            {EXPENSE_CATEGORIES.map((c) => (
              <NativeSelectOption key={c} value={c}>
                {c}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ex-date">Date</Label>
          <Input id="ex-date" type="date" max={todayISO()} value={form.date} onChange={(e) => set('date', e.target.value)} />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="ex-project">Project</Label>
        <NativeSelect id="ex-project" className="w-full" value={projectId} onChange={(e) => setProjectChoice(e.target.value)}>
          {mine.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.code} · {p.name}
            </NativeSelectOption>
          ))}
          {others.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.code} · {p.name}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="">No project (overhead)</NativeSelectOption>
        </NativeSelect>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {mileage ? (
          <div className="grid gap-1.5">
            <Label htmlFor="ex-miles">Miles</Label>
            <Input
              id="ex-miles"
              type="number"
              inputMode="decimal"
              min={0}
              value={form.miles ?? ''}
              onChange={(e) => set('miles', e.target.value ? Number(e.target.value) : null)}
            />
            <span className="text-xs text-muted-foreground">${mileageAmount(form.miles ?? 0).toFixed(2)}</span>
          </div>
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor="ex-amount">Amount</Label>
            <Input
              id="ex-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value)
                set('amount', Number(e.target.value.replace(/[$,]/g, '')) || 0)
              }}
            />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="ex-vendor">{mileage ? 'From and to' : 'Vendor'}</Label>
          <Input
            id="ex-vendor"
            value={form.vendor}
            onChange={(e) => set('vendor', e.target.value)}
            placeholder={mileage ? 'Shop to site' : 'Hampton Inn'}
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="ex-note">Note</Label>
        <Textarea id="ex-note" rows={2} value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="What it was for" />
      </div>

      {tried && errors.length > 0 && <p className={cn('text-sm text-div-red')}>{errors[0]}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending || reader.isPending}>
          Save expense
        </Button>
      </DialogFooter>
    </form>
  )
}
