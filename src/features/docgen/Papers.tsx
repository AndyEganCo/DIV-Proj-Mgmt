import type { ReactNode } from 'react'
import { DivLogo } from '@/components/DivMark'
import { coApprovalFlags, coExtPrice, coTotals, coUnitPrice } from '@/data/api'
import type { ChangeOrderForm, CoFormLine, GeneratedForm, KickoffForm, RfiForm, TransmittalForm } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'

/*
  Print previews of each Div form. Paper stays white in dark mode and prints
  on letter; the browser's print dialog saves it as a PDF. Layouts follow the
  real templates: gray section bands on the RFI, the "Contract modification"
  grid on the CO.
*/

const usd = (n: number) => {
  const s = Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
  return n < 0 ? `(${s})` : s
}
const d = (iso: string | null | undefined) => (iso ? formatDate(iso, 'M/d/yyyy') : '')
const long = (iso: string | null | undefined) => (iso ? formatDate(iso, 'MMMM d, yyyy') : '')

export function Paper({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mx-auto w-full max-w-[8.5in] bg-white p-5 text-[11px] leading-snug text-black shadow-sm ring-1 ring-black/10 sm:p-8 print:p-0 print:shadow-none print:ring-0', className)}>
      {children}
    </div>
  )
}

const Band = ({ children }: { children: ReactNode }) => <div className="bg-[#7B7B7B] px-2 py-0.5 text-center font-bold text-white">{children}</div>
const Lbl = ({ children }: { children: ReactNode }) => <span className="font-bold">{children} </span>

function Head({ title }: { title: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3 border-b border-black/20 pb-2">
      <DivLogo className="text-div-navy" />
      <div className="text-right font-display text-sm font-bold tracking-wide text-div-navy sm:text-base">{title}</div>
    </div>
  )
}

// ---------- RFI ----------

export function RfiPaper({ form: f }: { form: RfiForm }) {
  const cellCls = 'border border-black px-2 py-0.5'
  return (
    <Paper>
      <Head title="REQUEST FOR INFORMATION (RFI)" />
      <div className="grid grid-cols-[48%_52%] border border-black [&>div]:min-h-5">
        <div className={cellCls}>
          <Lbl>RFI #:</Lbl>
          {f.number.replace(/^RFI-/, '')}
        </div>
        <div className={cellCls}>
          <Lbl>SUBMITTED TO:</Lbl>
          {f.submittedTo}
        </div>
        <div className={cellCls}>
          <Lbl>DATE:</Lbl>
          {d(f.date)}
        </div>
        <div className={cellCls} />
        <div className={cellCls}>
          <Lbl>NEEDED BY:</Lbl>
          {d(f.neededBy)}
        </div>
        <div className={cellCls}>
          <Lbl>SUBMITTED BY:</Lbl>
          {f.submittedByCompany}
        </div>
        <div className={cellCls}>
          <Lbl>PROJECT:</Lbl>
          {f.projectName}
        </div>
        <div className={cellCls} />
        <div className={cellCls}>
          <Lbl>PROJECT #:</Lbl>
          {f.projectNumber}
        </div>
        <div className={cellCls} />
      </div>
      <div className="border-x border-black">
        <Band>RFI DESCRIPTION</Band>
        <div className="space-y-2 px-2 py-2">
          <p>{f.intro}</p>
          {f.items.map((it, i) => (
            <div key={i} className="space-y-0.5">
              <p className="whitespace-pre-wrap">
                {i + 1}. {it.question}
              </p>
              {it.reference && <p className="italic">Reference: {it.reference}</p>}
              {it.proposal && <p className="whitespace-pre-wrap">Proposed: {it.proposal}</p>}
            </div>
          ))}
          <p>{f.closing}</p>
        </div>
      </div>
      <div className="border border-black px-2 py-0.5">
        <Lbl>ATTACHMENTS:</Lbl>
        {f.attachments}
      </div>
      <div className="border-x border-b border-black px-2 py-0.5">
        <Lbl>SUBMITTED BY:</Lbl>
        {f.submittedByPerson}
      </div>
      <div className="border-x border-black">
        <Band>RESPONSE TO RFI</Band>
        <p className="min-h-16 px-2 py-2 whitespace-pre-wrap">{f.response}</p>
      </div>
      <div className="grid grid-cols-[48%_52%] border border-black">
        <div className="border-r border-black px-2 py-0.5">
          <Lbl>RESPONSE BY:</Lbl>
          {f.responseBy}
        </div>
        <div className="px-2 py-0.5">
          <Lbl>DATE:</Lbl>
          {d(f.responseDate)}
        </div>
      </div>
    </Paper>
  )
}

// ---------- Change order ----------

const X = ({ on }: { on: boolean }) => <span className="inline-block w-3 text-center font-bold">{on ? 'X' : ''}</span>

function CoLines({ title, lines, total, totalLabel }: { title: string; lines: CoFormLine[]; total: number; totalLabel: string }) {
  const rows = lines.filter((l) => l.qty !== 0 || l.model || l.description)
  return (
    <div className="mt-3">
      <div className="bg-[#D9D9D9] px-1 font-bold">{title}</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-[10px]">
          <thead>
            <tr className="[&>th]:border [&>th]:border-black [&>th]:px-1 [&>th]:font-bold">
              <th className="w-8">Item</th>
              <th>Manufacturer</th>
              <th>Model</th>
              <th>Description</th>
              <th className="w-8">Qty</th>
              <th>Unit Price</th>
              <th>Extended Price</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className="[&>td]:border [&>td]:border-black [&>td]:px-1">
                <td className="text-center">01</td>
                <td colSpan={6} className="text-neutral-500">
                  No lines
                </td>
              </tr>
            )}
            {rows.map((l, i) => (
              <tr key={i} className="align-top [&>td]:border [&>td]:border-black [&>td]:px-1">
                <td className="text-center tabular-nums">{String(i + 1).padStart(2, '0')}</td>
                <td>{l.manufacturer}</td>
                <td>{l.model}</td>
                <td>{l.description}</td>
                <td className="text-center tabular-nums">{l.qty || ''}</td>
                <td className="text-right tabular-nums">{usd(coUnitPrice(l))}</td>
                <td className="text-right tabular-nums">{usd(coExtPrice(l))}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={6} className="px-1 text-right font-bold">
                {totalLabel}
              </td>
              <td className="border border-black px-1 text-right font-bold tabular-nums">{usd(total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function CoPaper({ form: f, internal = false }: { form: ChangeOrderForm; internal?: boolean }) {
  const t = coTotals(f)
  const flags = internal ? coApprovalFlags(f) : []
  return (
    <Paper>
      <div className="mb-3 flex justify-center">
        <DivLogo className="text-div-navy" markClassName="size-9" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="border border-black p-1.5">
          <div className="grid grid-cols-[5rem_1fr] gap-x-2">
            <span className="font-bold">CLIENT:</span>
            <span className="font-bold">{f.client.name}</span>
            <span className="font-bold">ATTN:</span>
            <span>{f.client.attn}</span>
            <span className="font-bold">ADDRESS:</span>
            <span>{f.client.address1}</span>
            <span className="font-bold">ADDRESS:</span>
            <span>{f.client.address2}</span>
          </div>
        </div>
        <div className="border border-black p-1.5 text-center">
          <div className="font-display text-sm font-bold">CONTRACT MODIFICATION</div>
          <div className="font-display text-sm font-bold">CHANGE ORDER # {f.number}</div>
        </div>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr]">
        <div className="grid grid-cols-[minmax(9rem,auto)_1fr] border border-black text-[10px] [&>span]:border-b [&>span]:border-black/30 [&>span]:px-1">
          {(
            [
              ['CLIENT NAME', f.clientName],
              ['INTERNAL PROJECT NUMBER', f.projectNumber],
              ['MODIFICATION NUMBER', f.number],
              ['PROJECT MANAGER', f.projectManager],
              ['ACCOUNT MANAGER', f.accountManager],
              ['SUBMISSION DATE', long(f.submissionDate)],
              ['WRITTEN BY', f.writtenBy],
            ] as const
          ).flatMap(([k, v]) => [
            <span key={k} className="font-bold">
              {k}
            </span>,
            <span key={`${k}-v`}>{v}</span>,
          ])}
        </div>
        <div className="grid grid-cols-2 gap-2 border border-black p-1.5 text-[10px]">
          <div>
            <div className="font-bold">PROJECT IMPACT</div>
            <div>
              <X on={f.impact.schedule} /> SCHEDULE
            </div>
            <div>
              <X on={f.impact.equipment} /> EQUIPMENT
            </div>
            <div>
              <X on={f.impact.services} /> SERVICES
            </div>
            <div>
              <X on={f.impact.other} /> OTHER
            </div>
            <div>
              <X on={f.reason === 'clientRequest'} /> CLIENT REQUEST
            </div>
            <div>
              <X on={f.reason === 'scopeChange'} /> SCOPE CHANGE
            </div>
          </div>
          <div>
            <div className="font-bold">SHIP TO</div>
            <div>
              <X on={f.shipTo === 'norcross'} /> NORCROSS
            </div>
            <div>
              <X on={f.shipTo === 'clientSite'} /> CLIENT SITE
            </div>
            <div>
              <X on={f.shipTo === 'other'} /> OTHER {f.shipTo === 'other' ? f.shipToOther : '(Below)'}
            </div>
            <div className="mt-1 font-bold">TERMS</div>
            <div>
              <X on={f.terms === 'billComplete'} /> Bill Complete
            </div>
            <div>
              <X on={f.terms === '50/40/10'} /> 50/40/10
            </div>
            <div>
              <X on={f.terms === 'other'} /> Other {f.terms === 'other' ? f.termsOther : ''}
            </div>
          </div>
          <div className="col-span-2 border-t border-black pt-1 text-center">
            <div className="font-bold">MODIFICATION TITLE</div>
            <div>{f.title}</div>
          </div>
        </div>
      </div>
      <div className="mt-3 border border-black">
        <div className="bg-[#D9D9D9] px-1 font-bold">Narrative Summary</div>
        <p className="min-h-10 px-1 py-1 whitespace-pre-wrap">{f.narrative}</p>
      </div>
      <CoLines title="EQUIPMENT & HARDWARE MODIFICATIONS" lines={f.equipment} total={t.equipment} totalLabel="TOTAL EQUIPMENT & HARDWARE MODIFICATIONS:" />
      <CoLines title="PROFESSIONAL SERVICES & MISCELLANEOUS MODIFICATIONS" lines={f.services} total={t.services} totalLabel="TOTAL PROFESSIONAL SERVICES & MISCELLANEOUS MODIFICATIONS:" />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 text-[10px]">
          <div className="border border-black p-1">
            <span className="font-bold">Scheduled Completion Date Prior to Modification</span> {d(f.completionBefore)}
          </div>
          <div className="border border-black p-1">
            <span className="font-bold">Estimated Completion Date Inclusive of Modification</span> {d(f.completionAfter)}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-x-3 text-right">
          <span className="font-bold">NET MODIFICATION PRICE IMPACT</span>
          <span className="font-bold tabular-nums">{usd(t.net)}</span>
          <span>BASE CONTRACT VALUE*</span>
          <span className="tabular-nums">{usd(f.baseContractValue)}</span>
          <span>PRIOR MODIFICATIONS VALUE</span>
          <span className="tabular-nums">{usd(f.priorModificationsValue)}</span>
          <span className="font-bold">CURRENT PROJECT VALUE**</span>
          <span className="font-bold tabular-nums">{usd(t.currentProjectValue)}</span>
        </div>
      </div>
      <div className="mt-8 grid grid-cols-[2fr_1fr] gap-6 text-[10px]">
        <div className="border-t border-black pt-0.5 font-bold">CLIENT SIGNATURE</div>
        <div className="border-t border-black pt-0.5 font-bold">DATE</div>
      </div>
      <p className="mt-3 text-[9px]">*Base Contract Value is EXCLUSIVE of reimbursable expenses to include freight, travel, hardware, and taxes as applicable.</p>
      <p className="text-[9px]">**All additional reimbursable expenses to include freight, travel, hardware, and taxes will be additional as required.</p>
      <p className="mt-2 text-center text-[9px] font-bold text-div-red">CONFIDENTIAL</p>
      {internal && (
        <div className="mt-3 border-t border-dashed border-black/40 pt-2 text-[10px] print:hidden">
          <span className="font-bold">Internal, not printed: </span>
          margin {t.blendedMargin === null ? 'n/a' : `${(t.blendedMargin * 100).toFixed(1)}%`}, cost {usd(t.equipmentCost + t.servicesCost)}
          {flags.map((x) => (
            <div key={x} className="font-bold text-div-red">
              {x}
            </div>
          ))}
        </div>
      )}
    </Paper>
  )
}

// ---------- Transmittal ----------

const Check = ({ on, label }: { on: boolean; label: string }) => (
  <span className="mr-3 inline-flex items-center gap-1 whitespace-nowrap">
    <span className="inline-flex size-3 items-center justify-center border border-black text-[9px] font-bold">{on ? 'X' : ''}</span>
    {label}
  </span>
)

export function TransmittalPaper({ form: f }: { form: TransmittalForm }) {
  return (
    <Paper>
      <Head title="TRANSMITTAL" />
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[1fr_16rem]">
        <div>
          <Lbl>PROJECT:</Lbl>
          {f.projectNumber} / {f.projectName}
        </div>
        <div>
          <Lbl>NUMBER:</Lbl>
          {f.number}
        </div>
        <div className="whitespace-pre-wrap">
          <Lbl>TO:</Lbl>
          {f.to.company}
          {'\n'}
          {f.to.address}
        </div>
        <div>
          <Lbl>DATE:</Lbl>
          {long(f.date)}
        </div>
        <div>
          <Lbl>ATTN:</Lbl>
          {f.to.attn}
        </div>
        <div>
          <Lbl>RE:</Lbl>
          {f.re}
        </div>
      </div>
      <div className="mt-3 space-y-1 border-y border-black py-2">
        <div>
          <Lbl>WE ARE SENDING:</Lbl>
          {(['Product Data', 'Shop Drawings', 'Samples', 'Drawings', 'Other'] as const).map((s) => (
            <Check key={s} on={f.sending === s} label={s} />
          ))}
        </div>
        <div>
          <Lbl>SUBMITTED FOR:</Lbl>
          {(['Review and Approval', 'Information', 'Record', 'Construction'] as const).map((s) => (
            <Check key={s} on={f.submittedFor === s} label={s} />
          ))}
        </div>
        <div>
          <Lbl>DUE DATE:</Lbl>
          {long(f.dueDate)}
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[28rem] border-collapse">
          <thead>
            <tr className="bg-[#7B7B7B] text-left text-white [&>th]:px-1.5 [&>th]:py-0.5">
              <th>Submittal no</th>
              <th>Submittal name</th>
              <th>Revision</th>
              <th>Type</th>
              <th className="text-right">Copies</th>
            </tr>
          </thead>
          <tbody>
            {f.items.map((it, i) => (
              <tr key={i} className="border-b border-black/30 [&>td]:px-1.5 [&>td]:py-0.5">
                <td>{it.number}</td>
                <td>{it.name}</td>
                <td>{it.revision}</td>
                <td>{it.type}</td>
                <td className="text-right">{it.copies || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 space-y-1">
        <p className="whitespace-pre-wrap">
          <Lbl>REMARKS:</Lbl>
          {f.remarks}
        </p>
        <p>
          <Lbl>CC:</Lbl>
          {f.cc}
        </p>
        <p>
          <Lbl>FROM:</Lbl>
          {f.fromName}, One Diversified
        </p>
      </div>
    </Paper>
  )
}

// ---------- Kickoff and turnover ----------

export function KickoffPaper({ form: f }: { form: KickoffForm }) {
  const i = f.info
  const num = (n: number) => (n ? String(n) : '')
  const pairs: [string, string][] = [
    ['Customer name', i.customer],
    ['Project name', i.projectName],
    ['Sales executive', i.salesExec],
    ['Project number', i.projectNumber],
    ['Project manager', i.projectManager],
    ['Project value', i.projectValue ? usd(i.projectValue) : '$'],
    ['Project coordinator', i.coordinator],
    ['Shop location (build)', i.shopLocation],
    ['Engineer', i.engineer],
    ['Delivery location', i.deliveryLocation],
    ['Purchasing rep', i.purchasingRep],
    ['Full height racks', num(i.fullHeightRacks)],
    ['Program manager', i.programManager],
    ['Small racks', num(i.smallRacks)],
    ['Fab. manager', i.fabManager],
    ['Number of systems', num(i.systems)],
  ]
  const hours: [string, string][] = [
    ['Fabrication hours', num(f.hours.fabrication)],
    ['Control hours', num(f.hours.control)],
    ['DSP hours', num(f.hours.dsp)],
    ['Shop testing hours', num(f.hours.shopTesting)],
    ['Field commissioning hours', num(f.hours.fieldCommissioning)],
    ['Rack ship date', d(f.dates.rackShip)],
    ['Rack test date', d(f.dates.rackTest)],
    ['Client turnover date', d(f.dates.clientTurnover)],
    ['First date of operations', d(f.dates.firstOperations)],
  ]
  const grid = (rows: [string, string][]) => (
    <div className="grid grid-cols-[9rem_1fr] border-l border-t border-black sm:grid-cols-[9rem_1fr_9rem_1fr] [&>span]:border-r [&>span]:border-b [&>span]:border-black [&>span]:px-1">
      {rows.flatMap(([k, v]) => [
        <span key={k} className="font-bold">
          {k}:
        </span>,
        <span key={`${k}-v`}>{v}</span>,
      ])}
    </div>
  )
  const sections = [...new Set(f.questions.map((q) => q.section))]
  return (
    <Paper>
      <Head title="IMPLEMENTATION KICKOFF AND TURNOVER" />
      <p className="text-right text-[9px] italic">Save in DPC. Update date at each modification.</p>
      <p className="mb-2">
        <Lbl>Creation date:</Lbl>
        {d(f.createdDate)} <Lbl>Date modified:</Lbl>
        {d(f.modifiedDate)}
      </p>
      <Band>Project information</Band>
      {grid(pairs)}
      <p className="py-1 text-[9px] italic">Note: Standard workplace build needs 2 weeks notice, larger builds need 4 weeks notice</p>
      <Band>Hours and dates</Band>
      {grid(hours)}
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="bg-[#7B7B7B] text-left text-white [&>th]:px-1">
            <th>Engineering deliverables</th>
            <th>Date</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {f.deliverables.map((x) => (
            <tr key={x.label} className="border-b border-black/30 [&>td]:px-1">
              <td>{x.label}</td>
              <td>{d(x.date)}</td>
              <td>{x.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sections.map((s) => (
        <table key={s} className="mt-3 w-full border-collapse">
          <thead>
            <tr className="bg-[#7B7B7B] text-left text-white [&>th]:px-1">
              <th className="w-1/2">{s}</th>
              <th className="w-16">Answer</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {f.questions
              .filter((q) => q.section === s)
              .map((q) => (
                <tr key={q.question} className="border-b border-black/30 [&>td]:px-1">
                  <td>{q.question}</td>
                  <td>{q.answer}</td>
                  <td>{q.notes}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
      <div className="mt-3">
        <Band>Scope of work and notes</Band>
        <p className="min-h-12 border-x border-b border-black px-1 py-1 whitespace-pre-wrap">{f.scope}</p>
      </div>
    </Paper>
  )
}

export function FormPaper({ form, internal }: { form: GeneratedForm; internal?: boolean }) {
  switch (form.kind) {
    case 'changeOrder':
      return <CoPaper form={form} internal={internal} />
    case 'rfi':
      return <RfiPaper form={form} />
    case 'transmittal':
      return <TransmittalPaper form={form} />
    case 'kickoff':
      return <KickoffPaper form={form} />
  }
}
