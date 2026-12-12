import { Plus, Trash2 } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { coExtPrice, coUnitPrice, emptyCoLine } from '@/data/api'
import type { ChangeOrderForm, CoFormLine, GeneratedForm, KickoffForm, RfiForm, TransmittalForm } from '@/data/types'
import { cn } from '@/lib/utils'

/*
  Field editors for each form. Every field starts filled from project data;
  the PM only fixes or adds what the app cannot know.
*/

type Set<T> = (next: T) => void

function Field({ label, children, className }: { label: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId()
  return (
    <div className={cn('grid gap-1', className)}>
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children(id)}
    </div>
  )
}

const Text = ({ label, value, onChange, className }: { label: string; value: string; onChange: Set<string>; className?: string }) => (
  <Field label={label} className={className}>
    {(id) => <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />}
  </Field>
)

const Area = ({ label, value, onChange, rows = 3, className }: { label: string; value: string; onChange: Set<string>; rows?: number; className?: string }) => (
  <Field label={label} className={className}>
    {(id) => <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />}
  </Field>
)

const DateIn = ({ label, value, onChange }: { label: string; value: string | null; onChange: Set<string | null> }) => (
  <Field label={label}>{(id) => <Input id={id} type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />}</Field>
)

const Num = ({ label, value, onChange, step = 1, className }: { label: string; value: number; onChange: Set<number>; step?: number; className?: string }) => (
  <Field label={label} className={className}>
    {(id) => <Input id={id} type="number" inputMode="decimal" step={step} value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Number(e.target.value) || 0)} />}
  </Field>
)

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: Set<T> }) {
  return (
    <Field label={label}>
      {(id) => (
        <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className="w-full">
          {options.map(([v, l]) => (
            <NativeSelectOption key={v} value={v}>
              {l}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
    </Field>
  )
}

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: Set<boolean> }) {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  )
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

// ---------- Change order ----------

function LineRows({ lines, onChange, label }: { lines: CoFormLine[]; onChange: Set<CoFormLine[]>; label: string }) {
  const set = (i: number, patch: Partial<CoFormLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <div className="space-y-3">
      {lines.length === 0 && <p className="text-sm text-muted-foreground">No lines yet.</p>}
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border p-3 @sm:grid-cols-6" aria-label={`${label} line ${i + 1}`} role="group">
          <Text label="Manufacturer" value={l.manufacturer} onChange={(v) => set(i, { manufacturer: v })} className="@sm:col-span-2" />
          <Text label="Model" value={l.model} onChange={(v) => set(i, { model: v })} className="@sm:col-span-2" />
          <Num label="Qty" value={l.qty} onChange={(v) => set(i, { qty: v })} />
          <div className="flex items-end justify-end">
            <Button variant="ghost" size="icon" aria-label={`Remove ${label.toLowerCase()} line ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
          <Text label="Description" value={l.description} onChange={(v) => set(i, { description: v })} className="col-span-2 @sm:col-span-6" />
          <Num label="Unit cost" value={l.unitCost} step={0.01} onChange={(v) => set(i, { unitCost: v })} className="@sm:col-span-2" />
          <Num label="Margin %" value={Math.round(l.margin * 1000) / 10} step={0.5} onChange={(v) => set(i, { margin: v / 100 })} />
          <div className="col-span-1 grid content-end text-right text-xs @sm:col-span-3">
            <span className="text-muted-foreground">Unit price {usd(coUnitPrice(l))}</span>
            <span className="font-semibold tabular-nums">Extended {usd(coExtPrice(l))}</span>
          </div>
          <Text label="Notes (internal)" value={l.notes} onChange={(v) => set(i, { notes: v })} className="col-span-2 @sm:col-span-6" />
        </div>
      ))}
    </div>
  )
}

export function CoEditor({ form: f, onChange }: { form: ChangeOrderForm; onChange: Set<ChangeOrderForm> }) {
  const set = (patch: Partial<ChangeOrderForm>) => onChange({ ...f, ...patch })
  return (
    <div className="space-y-5">
      <Section title="Change order">
        <div className="grid gap-3 @sm:grid-cols-[8rem_1fr]">
          <Text label="CO number" value={f.number} onChange={(v) => set({ number: v })} />
          <Text label="Modification title" value={f.title} onChange={(v) => set({ title: v })} />
        </div>
        <Area label="Narrative summary" rows={4} value={f.narrative} onChange={(v) => set({ narrative: v })} />
        <div className="grid gap-3 @sm:grid-cols-3">
          <Text label="From RFI" value={f.rfiRef} onChange={(v) => set({ rfiRef: v })} />
          <DateIn label="Submission date" value={f.submissionDate} onChange={(v) => set({ submissionDate: v ?? f.submissionDate })} />
          <Text label="Written by" value={f.writtenBy} onChange={(v) => set({ writtenBy: v })} />
        </div>
      </Section>
      <Section title="Client">
        <div className="grid gap-3 @sm:grid-cols-2">
          <Text label="Client" value={f.client.name} onChange={(v) => set({ client: { ...f.client, name: v } })} />
          <Text label="Attention" value={f.client.attn} onChange={(v) => set({ client: { ...f.client, attn: v } })} />
          <Text label="Address" value={f.client.address1} onChange={(v) => set({ client: { ...f.client, address1: v } })} />
          <Text label="City, state" value={f.client.address2} onChange={(v) => set({ client: { ...f.client, address2: v } })} />
          <Text label="Project manager" value={f.projectManager} onChange={(v) => set({ projectManager: v })} />
          <Text label="Account manager" value={f.accountManager} onChange={(v) => set({ accountManager: v })} />
        </div>
      </Section>
      <Section title="Impact, ship to and terms">
        <div className="grid gap-2 @sm:grid-cols-4">
          <Tick label="Schedule" checked={f.impact.schedule} onChange={(v) => set({ impact: { ...f.impact, schedule: v } })} />
          <Tick label="Equipment" checked={f.impact.equipment} onChange={(v) => set({ impact: { ...f.impact, equipment: v } })} />
          <Tick label="Services" checked={f.impact.services} onChange={(v) => set({ impact: { ...f.impact, services: v } })} />
          <Tick label="Other" checked={f.impact.other} onChange={(v) => set({ impact: { ...f.impact, other: v } })} />
        </div>
        <div className="grid gap-3 @sm:grid-cols-3">
          <Pick label="Reason" value={f.reason} onChange={(v) => set({ reason: v })} options={[['clientRequest', 'Client request'], ['scopeChange', 'Scope change']]} />
          <Pick label="Ship to" value={f.shipTo} onChange={(v) => set({ shipTo: v })} options={[['clientSite', 'Client site'], ['norcross', 'Norcross'], ['other', 'Other']]} />
          <Pick label="Terms" value={f.terms} onChange={(v) => set({ terms: v })} options={[['50/40/10', '50/40/10 (standard)'], ['billComplete', 'Bill complete'], ['other', 'Other']]} />
        </div>
        {(f.shipTo === 'other' || f.terms === 'other') && (
          <div className="grid gap-3 @sm:grid-cols-2">
            {f.shipTo === 'other' && <Text label="Ship to, other" value={f.shipToOther} onChange={(v) => set({ shipToOther: v })} />}
            {f.terms === 'other' && <Text label="Terms, other" value={f.termsOther} onChange={(v) => set({ termsOther: v })} />}
          </div>
        )}
      </Section>
      <Section
        title="Equipment and hardware"
        action={
          <Button variant="outline" size="sm" onClick={() => set({ equipment: [...f.equipment, emptyCoLine()] })}>
            <Plus /> Add line
          </Button>
        }
      >
        <LineRows label="Equipment" lines={f.equipment} onChange={(v) => set({ equipment: v })} />
      </Section>
      <Section
        title="Professional services"
        action={
          <Button variant="outline" size="sm" onClick={() => set({ services: [...f.services, { ...emptyCoLine(), manufacturer: 'Diversified', qty: 0 }] })}>
            <Plus /> Add line
          </Button>
        }
      >
        <LineRows label="Services" lines={f.services} onChange={(v) => set({ services: v })} />
      </Section>
      <Section title="Contract and schedule">
        <div className="grid gap-3 @sm:grid-cols-2">
          <Num label="Base contract value" step={0.01} value={f.baseContractValue} onChange={(v) => set({ baseContractValue: v })} />
          <Num label="Prior modifications value" step={0.01} value={f.priorModificationsValue} onChange={(v) => set({ priorModificationsValue: v })} />
          <DateIn label="Completion before this change" value={f.completionBefore} onChange={(v) => set({ completionBefore: v })} />
          <DateIn label="Completion with this change" value={f.completionAfter} onChange={(v) => set({ completionAfter: v })} />
        </div>
      </Section>
    </div>
  )
}

// ---------- RFI ----------

export function RfiEditor({ form: f, onChange }: { form: RfiForm; onChange: Set<RfiForm> }) {
  const set = (patch: Partial<RfiForm>) => onChange({ ...f, ...patch })
  const setItem = (i: number, patch: Partial<RfiForm['items'][number]>) => set({ items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) })
  return (
    <div className="space-y-5">
      <Section title="RFI">
        <div className="grid gap-3 @sm:grid-cols-[8rem_1fr]">
          <Text label="RFI number" value={f.number} onChange={(v) => set({ number: v })} />
          <Text label="Title" value={f.title} onChange={(v) => set({ title: v })} />
        </div>
        <div className="grid gap-3 @sm:grid-cols-2">
          <Text label="Submitted to" value={f.submittedTo} onChange={(v) => set({ submittedTo: v })} />
          <Text label="Submitted by" value={f.submittedByPerson} onChange={(v) => set({ submittedByPerson: v })} />
          <DateIn label="Date" value={f.date} onChange={(v) => set({ date: v ?? f.date })} />
          <DateIn label="Needed by" value={f.neededBy} onChange={(v) => set({ neededBy: v ?? f.neededBy })} />
        </div>
      </Section>
      <Section
        title="Questions"
        action={
          <Button variant="outline" size="sm" onClick={() => set({ items: [...f.items, { question: '', proposal: '', reference: '' }] })}>
            <Plus /> Add question
          </Button>
        }
      >
        <Area label="Opening line" rows={2} value={f.intro} onChange={(v) => set({ intro: v })} />
        {f.items.map((it, i) => (
          <div key={i} role="group" aria-label={`Question ${i + 1}`} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Question {i + 1}</span>
              <Button variant="ghost" size="icon" aria-label={`Remove question ${i + 1}`} disabled={f.items.length === 1} onClick={() => set({ items: f.items.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
            <Area label="What the documents say and what is wrong" value={it.question} onChange={(v) => setItem(i, { question: v })} />
            <div className="grid gap-2 @sm:grid-cols-2">
              <Text label="Reference (spec, sheet, item)" value={it.reference} onChange={(v) => setItem(i, { reference: v })} />
              <Text label="We propose" value={it.proposal} onChange={(v) => setItem(i, { proposal: v })} />
            </div>
          </div>
        ))}
        <Area label="Closing line" rows={2} value={f.closing} onChange={(v) => set({ closing: v })} />
        <Text label="Attachments" value={f.attachments} onChange={(v) => set({ attachments: v })} />
      </Section>
      <Section title="Response">
        <Area label="Response to RFI" rows={3} value={f.response} onChange={(v) => set({ response: v })} />
        <div className="grid gap-3 @sm:grid-cols-2">
          <Text label="Response by" value={f.responseBy} onChange={(v) => set({ responseBy: v })} />
          <DateIn label="Response date" value={f.responseDate} onChange={(v) => set({ responseDate: v })} />
        </div>
      </Section>
    </div>
  )
}

// ---------- Transmittal ----------

export function TransmittalEditor({ form: f, onChange }: { form: TransmittalForm; onChange: Set<TransmittalForm> }) {
  const set = (patch: Partial<TransmittalForm>) => onChange({ ...f, ...patch })
  const setItem = (i: number, patch: Partial<TransmittalForm['items'][number]>) => set({ items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) })
  return (
    <div className="space-y-5">
      <Section title="Transmittal">
        <div className="grid gap-3 @sm:grid-cols-[8rem_1fr]">
          <Text label="Number" value={f.number} onChange={(v) => set({ number: v })} />
          <Text label="Re" value={f.re} onChange={(v) => set({ re: v })} />
        </div>
        <div className="grid gap-3 @sm:grid-cols-2">
          <Text label="To (company)" value={f.to.company} onChange={(v) => set({ to: { ...f.to, company: v } })} />
          <Text label="Attention" value={f.to.attn} onChange={(v) => set({ to: { ...f.to, attn: v } })} />
          <Text label="Address" value={f.to.address} onChange={(v) => set({ to: { ...f.to, address: v } })} className="@sm:col-span-2" />
          <Pick
            label="We are sending"
            value={f.sending}
            onChange={(v) => set({ sending: v })}
            options={(['Product Data', 'Shop Drawings', 'Samples', 'Drawings', 'Other'] as const).map((s) => [s, s])}
          />
          <Pick
            label="Submitted for"
            value={f.submittedFor}
            onChange={(v) => set({ submittedFor: v })}
            options={(['Review and Approval', 'Information', 'Record', 'Construction'] as const).map((s) => [s, s])}
          />
          <DateIn label="Date" value={f.date} onChange={(v) => set({ date: v ?? f.date })} />
          <DateIn label="Due date" value={f.dueDate} onChange={(v) => set({ dueDate: v })} />
        </div>
      </Section>
      <Section
        title="Items"
        action={
          <Button variant="outline" size="sm" onClick={() => set({ items: [...f.items, { number: '', name: '', revision: '', type: f.sending, copies: 1 }] })}>
            <Plus /> Add item
          </Button>
        }
      >
        {f.items.map((it, i) => (
          <div key={i} role="group" aria-label={`Item ${i + 1}`} className="grid grid-cols-2 gap-2 rounded-lg border p-3 @sm:grid-cols-6">
            <Text label="Submittal no" value={it.number} onChange={(v) => setItem(i, { number: v })} className="@sm:col-span-2" />
            <Text label="Name" value={it.name} onChange={(v) => setItem(i, { name: v })} className="@sm:col-span-3" />
            <div className="flex items-end justify-end">
              <Button variant="ghost" size="icon" aria-label={`Remove item ${i + 1}`} onClick={() => set({ items: f.items.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
            <Text label="Revision" value={it.revision} onChange={(v) => setItem(i, { revision: v })} className="@sm:col-span-2" />
            <Text label="Type" value={it.type} onChange={(v) => setItem(i, { type: v })} className="@sm:col-span-2" />
            <Num label="Copies" value={it.copies} onChange={(v) => setItem(i, { copies: v })} className="@sm:col-span-2" />
          </div>
        ))}
        <Area label="Remarks" value={f.remarks} onChange={(v) => set({ remarks: v })} />
        <Text label="CC" value={f.cc} onChange={(v) => set({ cc: v })} />
      </Section>
    </div>
  )
}

// ---------- Kickoff ----------

export function KickoffEditor({ form: f, onChange }: { form: KickoffForm; onChange: Set<KickoffForm> }) {
  const set = (patch: Partial<KickoffForm>) => onChange({ ...f, ...patch })
  const info = (patch: Partial<KickoffForm['info']>) => set({ info: { ...f.info, ...patch } })
  const hours = (patch: Partial<KickoffForm['hours']>) => set({ hours: { ...f.hours, ...patch } })
  const dates = (patch: Partial<KickoffForm['dates']>) => set({ dates: { ...f.dates, ...patch } })
  const sections = [...new Set(f.questions.map((q) => q.section))]
  const setQ = (question: string, patch: Partial<KickoffForm['questions'][number]>) => set({ questions: f.questions.map((q) => (q.question === question ? { ...q, ...patch } : q)) })
  return (
    <div className="space-y-5">
      <Section title="Project information">
        <div className="grid gap-3 @sm:grid-cols-2">
          <Text label="Purchasing rep" value={f.info.purchasingRep} onChange={(v) => info({ purchasingRep: v })} />
          <Text label="Fab. manager" value={f.info.fabManager} onChange={(v) => info({ fabManager: v })} />
          <Text label="Shop location (build)" value={f.info.shopLocation} onChange={(v) => info({ shopLocation: v })} />
          <Text label="Delivery location" value={f.info.deliveryLocation} onChange={(v) => info({ deliveryLocation: v })} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Num label="Full height racks" value={f.info.fullHeightRacks} onChange={(v) => info({ fullHeightRacks: v })} />
          <Num label="Small racks" value={f.info.smallRacks} onChange={(v) => info({ smallRacks: v })} />
          <Num label="Systems" value={f.info.systems} onChange={(v) => info({ systems: v })} />
        </div>
      </Section>
      <Section title="Hours and dates">
        <div className="grid grid-cols-2 gap-3 @sm:grid-cols-3">
          <Num label="Fabrication hours" value={f.hours.fabrication} onChange={(v) => hours({ fabrication: v })} />
          <Num label="Control hours" value={f.hours.control} onChange={(v) => hours({ control: v })} />
          <Num label="DSP hours" value={f.hours.dsp} onChange={(v) => hours({ dsp: v })} />
          <Num label="Shop testing hours" value={f.hours.shopTesting} onChange={(v) => hours({ shopTesting: v })} />
          <Num label="Field commissioning hours" value={f.hours.fieldCommissioning} onChange={(v) => hours({ fieldCommissioning: v })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <DateIn label="Rack test" value={f.dates.rackTest} onChange={(v) => dates({ rackTest: v })} />
          <DateIn label="Rack ship" value={f.dates.rackShip} onChange={(v) => dates({ rackShip: v })} />
          <DateIn label="Client turnover" value={f.dates.clientTurnover} onChange={(v) => dates({ clientTurnover: v })} />
          <DateIn label="First date of operations" value={f.dates.firstOperations} onChange={(v) => dates({ firstOperations: v })} />
        </div>
      </Section>
      {sections.map((s) => (
        <Section key={s} title={s}>
          {f.questions
            .filter((q) => q.section === s)
            .map((q) => (
              <div key={q.question} className="grid gap-2 @sm:grid-cols-[1fr_7rem_1fr] @sm:items-end">
                <p className="text-sm">{q.question}</p>
                <Text label="Answer" value={q.answer} onChange={(v) => setQ(q.question, { answer: v })} />
                <Text label="Notes" value={q.notes} onChange={(v) => setQ(q.question, { notes: v })} />
              </div>
            ))}
        </Section>
      ))}
      <Section title="Scope of work and notes">
        <Area label="Scope of work" rows={4} value={f.scope} onChange={(v) => set({ scope: v })} />
      </Section>
    </div>
  )
}

export function FormEditor({ form, onChange }: { form: GeneratedForm; onChange: Set<GeneratedForm> }) {
  switch (form.kind) {
    case 'changeOrder':
      return <CoEditor form={form} onChange={onChange} />
    case 'rfi':
      return <RfiEditor form={form} onChange={onChange} />
    case 'transmittal':
      return <TransmittalEditor form={form} onChange={onChange} />
    case 'kickoff':
      return <KickoffEditor form={form} onChange={onChange} />
  }
}
