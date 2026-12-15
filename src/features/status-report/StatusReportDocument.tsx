import type { ReactNode } from 'react'
import { DivLogo } from '@/components/DivMark'
import { CLIENT_PHASES, CONTACT_ROLES, KEY_ROLE_LABEL } from '@/data/api'
import type { HealthStatus, MilestoneState, PaymentStatus, StatusHealth, StatusNarrative, StatusReportSnapshot } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { HEALTH_DOT, money } from './parts'

export interface StatusReportDocumentProps {
  weekOf: string
  health: StatusHealth
  estCompletion: string
  narrative: StatusNarrative
  snapshot: StatusReportSnapshot
  /** Shown in the footer: "Published Dec 11, 2026 by Marcus Bell" or "Draft" */
  footerNote?: string
  className?: string
}

const MILESTONE_TEXT: Record<MilestoneState, string> = {
  Complete: 'text-[#00776f]',
  'In progress': 'text-div-blue-deep',
  Behind: 'text-div-red',
  'Not started': 'text-neutral-500',
}
const PAYMENT_TEXT: Record<PaymentStatus, string> = {
  Paid: 'text-[#00776f]',
  'Partly paid': 'text-[#a35a00]',
  Invoiced: 'text-div-blue-deep',
  'Not invoiced': 'text-neutral-500',
}

/**
 * The client facing weekly status report. Paper stays white in dark mode and
 * prints on letter; the browser's print dialog saves it as a PDF.
 */
export function StatusReportDocument({ weekOf, health, estCompletion, narrative, snapshot, footerNote, className }: StatusReportDocumentProps) {
  const { project, team, financials } = snapshot
  const phase = CLIENT_PHASES[snapshot.phaseIndex]
  const contacts = CONTACT_ROLES.map((r) => team.find((t) => t.role === r)).filter((t) => !!t)
  // The beta has no contract or billing data until D365 is reached: leave the section out
  const showFinancials = financials.originalContract > 0 || financials.lines.length > 0

  return (
    <article
      className={cn(
        'status-report mx-auto max-w-4xl rounded-xl border bg-white p-5 text-[13px] leading-relaxed text-neutral-800 sm:p-10',
        'print:max-w-none print:rounded-none print:border-0 print:p-0',
        className,
      )}
      aria-label="Project status report"
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-300 pb-4">
        <div className="min-w-0">
          <DivLogo className="text-div-navy" />
          <h1 className="mt-3 font-display text-xl font-bold text-div-navy sm:text-2xl">Project status report</h1>
          <p className="mt-0.5 text-sm text-neutral-600">
            {project.client} · {project.name}
          </p>
        </div>
        <dl className="text-right text-xs">
          <dt className="text-neutral-500">Week of</dt>
          <dd className="font-display text-base font-bold text-div-navy">{formatDate(weekOf)}</dd>
          <dt className="mt-1 text-neutral-500">Project number</dt>
          <dd className="font-medium text-neutral-800 tabular-nums">{project.number}</dd>
        </dl>
      </header>

      {/* Health */}
      <dl className="mt-4 grid grid-cols-2 border border-neutral-300 sm:grid-cols-4 print:grid-cols-4">
        <HealthCell label="Overall status" value={health.overall} />
        <HealthCell label="Schedule" value={health.schedule} />
        <HealthCell label="Budget" value={health.budget} />
        <div className="border-neutral-300 px-3 py-2.5 sm:border-l print:border-l">
          <dt className="text-[11px] font-semibold tracking-wide text-neutral-500 uppercase">Est. completion</dt>
          <dd className="mt-0.5 font-semibold text-neutral-900">{formatDate(estCompletion)}</dd>
        </div>
      </dl>

      {/* Team and narrative */}
      <div className="mt-6 grid gap-6 sm:grid-cols-[13rem_1fr] print:grid-cols-[13rem_1fr]">
        <section aria-label="Project team">
          <SectionTitle>Project team</SectionTitle>
          {team.length === 0 && <Empty>No team set yet.</Empty>}
          <dl className="space-y-2">
            {team.map((t) => (
              <div key={t.role}>
                <dt className="text-[11px] text-neutral-500">{KEY_ROLE_LABEL[t.role]}</dt>
                <dd className="font-medium text-neutral-900">{t.name}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="min-w-0 space-y-4">
          <section aria-label="Status summary">
            <SectionTitle>Status summary</SectionTitle>
            <p className="whitespace-pre-line">{narrative.summary || <Empty>No summary yet.</Empty>}</p>
          </section>
          <ListSection title="Completed this period" items={narrative.completed} />
          <ListSection title="Looking ahead, next two weeks" items={narrative.lookingAhead} />
          <ListSection title="Challenges and risks" items={narrative.risks} empty="No open challenges or risks." />
          <ListSection title="What we need from you" items={narrative.needFromClient} empty="Nothing needed from you this week." />
        </div>
      </div>

      {/* Journey */}
      <section className="mt-7 break-inside-avoid" aria-label="Project journey">
        <SectionTitle>Project journey</SectionTitle>
        <ol className="grid grid-cols-5 border border-neutral-300">
          {CLIENT_PHASES.map((p, i) => {
            const current = i === snapshot.phaseIndex
            const done = i < snapshot.phaseIndex
            return (
              <li
                key={p.name}
                aria-current={current ? 'step' : undefined}
                className={cn('border-neutral-300 px-1.5 py-2 text-center not-first:border-l sm:px-2', current && 'bg-div-navy text-white print-exact')}
              >
                <div className={cn('text-xs font-bold tabular-nums', current ? 'text-white' : done ? 'text-div-navy' : 'text-neutral-400')}>{i + 1}</div>
                <div className={cn('text-[11px] leading-tight font-semibold', !current && !done && 'text-neutral-400')}>{p.name}</div>
                <div className={cn('mt-0.5 hidden text-[10px] leading-tight sm:block print:block', current ? 'text-white/75' : 'text-neutral-500')}>{p.detail}</div>
              </li>
            )
          })}
        </ol>
        <p className="mt-2 text-xs text-neutral-600">
          Current phase: <span className="font-semibold text-neutral-900">Step {snapshot.phaseIndex + 1}, {phase.name}</span>
          {snapshot.phaseEstCompletion && (
            <>
              {' '}
              · Estimated phase completion <span className="font-semibold text-neutral-900">{formatDate(snapshot.phaseEstCompletion)}</span>
            </>
          )}
        </p>
      </section>

      {/* Site activity from the signed daily logs */}
      {snapshot.siteActivity && (
        <section className="mt-7 break-inside-avoid" aria-label="Site activity this week">
          <SectionTitle>Site activity this week</SectionTitle>
          <dl className="grid grid-cols-1 border border-neutral-300 sm:grid-cols-4 print:grid-cols-4">
            <Figure label="Days on site" value={String(snapshot.siteActivity.daysLogged)} />
            <Figure label="Crew hours" value={String(snapshot.siteActivity.crewHours)} />
            <Figure label="Hours lost to delays" value={String(snapshot.siteActivity.delayHours)} />
            <Figure label="Deliveries received" value={String(snapshot.siteActivity.deliveries)} />
          </dl>
          {snapshot.siteActivity.topDelayCause && (
            <p className="mt-2 text-xs text-neutral-600">
              Most time lost to: <span className="font-semibold text-neutral-900">{snapshot.siteActivity.topDelayCause}</span>
            </p>
          )}
        </section>
      )}

      {/* Schedule */}
      {snapshot.milestones.length > 0 && (
        <section className="mt-7" aria-label="Project schedule">
          <SectionTitle>Project schedule</SectionTitle>
          <Table head={['Milestone', 'Start', 'Target', '% done', 'Status']} align={['l', 'l', 'l', 'r', 'l']}>
            {snapshot.milestones.map((m, i) => (
              <tr key={`${i}-${m.name}`} className="break-inside-avoid border-b border-neutral-200 last:border-0">
                <td className="py-1.5 pr-2 font-medium text-neutral-900">{m.name}</td>
                <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums">{formatDate(m.start, 'MMM d, yyyy')}</td>
                <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums">
                  {formatDate(m.target, 'MMM d, yyyy')}
                  {!!m.slipDays && m.percentComplete < 100 && <span className="ml-1 text-xs font-semibold text-[#a35a00]">+{m.slipDays}d</span>}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{m.percentComplete}%</td>
                <td className={cn('py-1.5 font-semibold whitespace-nowrap', MILESTONE_TEXT[m.state])}>{m.state}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      {/* Action items */}
      <section className="mt-7" aria-label="Action items and RFI log">
        <SectionTitle>Action items and RFI log</SectionTitle>
        {snapshot.actionItems.length === 0 ? (
          <Empty>No open action items or RFIs.</Empty>
        ) : (
          <Table head={['No.', 'Open item or action required', 'Assigned to', 'Due']} align={['l', 'l', 'l', 'l']}>
            {snapshot.actionItems.map((a) => (
              <tr key={a.issueId} className="break-inside-avoid border-b border-neutral-200 align-top last:border-0">
                <td className="py-1.5 pr-2 whitespace-nowrap text-neutral-500 tabular-nums">{a.number}</td>
                <td className="py-1.5 pr-2 text-neutral-900">{a.title}</td>
                <td className="py-1.5 pr-2">{a.assignedTo}</td>
                <td className={cn('py-1.5 whitespace-nowrap tabular-nums', a.pastDue && 'font-semibold text-div-red')}>
                  {a.dueDate ? formatDate(a.dueDate, 'MMM d') : ''}
                  {a.pastDue && <span className="sr-only"> past due</span>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      {/* Financials */}
      {showFinancials && (
        <section className="mt-7" aria-label="Project financial log">
          <SectionTitle>Project financial log</SectionTitle>
          <dl className="grid grid-cols-1 border border-neutral-300 sm:grid-cols-3 print:grid-cols-3">
            <Figure label="Original contract value" value={money(financials.originalContract)} />
            <Figure label="Contract executed" value={financials.executedDate ? formatDate(financials.executedDate) : 'Not yet'} />
            <Figure label="Project number" value={project.number} />
          </dl>
          <div className="mt-3">
            <Table head={['Line item', 'Value', 'Contract', 'Invoiced', 'Payment']} align={['l', 'r', 'l', 'r', 'l']}>
              {financials.lines.map((l) => (
                <tr key={l.label} className="break-inside-avoid border-b border-neutral-200 last:border-0">
                  <td className="py-1.5 pr-2 text-neutral-900">{l.label}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{money(l.value)}</td>
                  <td className={cn('py-1.5 pr-2', l.contractStatus === 'Not issued' && 'text-neutral-500')}>{l.contractStatus}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{money(l.invoiced)}</td>
                  <td className={cn('py-1.5 font-semibold whitespace-nowrap', PAYMENT_TEXT[l.payment])}>{l.payment}</td>
                </tr>
              ))}
            </Table>
          </div>
          <dl className="mt-3 grid grid-cols-2 border border-neutral-300 sm:grid-cols-4 print:grid-cols-4">
            <Figure label="Total contract value" value={money(financials.totals.contract)} />
            <Figure label="Total invoiced" value={money(financials.totals.invoiced)} />
            <Figure label="Total paid" value={money(financials.totals.paid)} />
            <Figure label="Remaining to invoice" value={money(financials.totals.remaining)} />
          </dl>
        </section>
      )}

      {/* Contacts */}
      {contacts.length > 0 && (
        <section className="mt-7 break-inside-avoid" aria-label="Key contacts">
          <SectionTitle>Key contacts</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-3 print:grid-cols-3">
            {contacts.map((c) => (
              <div key={c.role}>
                <div className="text-[11px] text-neutral-500">{KEY_ROLE_LABEL[c.role]}</div>
                <div className="font-semibold text-neutral-900">{c.name}</div>
                <div className="text-xs text-neutral-600">{c.title}</div>
                <a href={`mailto:${c.email}`} className="block text-xs break-all text-div-blue-deep">
                  {c.email}
                </a>
                {c.phone && <div className="text-xs tabular-nums">{c.phone}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="mt-8 flex flex-wrap justify-between gap-2 border-t border-neutral-300 pt-3 text-[11px] text-neutral-500">
        <span>
          {project.code} · Data as of {formatDate(snapshot.asOf)}
        </span>
        {footerNote && <span>{footerNote}</span>}
      </footer>
    </article>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 border-b border-neutral-300 pb-1 font-display text-xs font-bold tracking-wider text-div-navy uppercase break-after-avoid">{children}</h2>
}

function Empty({ children }: { children: ReactNode }) {
  return <span className="text-neutral-500">{children}</span>
}

function ListSection({ title, items, empty = 'None this period.' }: { title: string; items: string[]; empty?: string }) {
  const clean = items.map((s) => s.trim()).filter(Boolean)
  return (
    <section aria-label={title}>
      <SectionTitle>{title}</SectionTitle>
      {clean.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="list-disc space-y-0.5 pl-4 marker:text-neutral-400">
          {clean.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function HealthCell({ label, value }: { label: string; value: HealthStatus }) {
  return (
    <div className="border-neutral-300 px-3 py-2.5 not-first:border-l [&:nth-child(3)]:border-l-0 sm:[&:nth-child(3)]:border-l print:[&:nth-child(3)]:border-l">
      <dt className="text-[11px] font-semibold tracking-wide text-neutral-500 uppercase">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1.5 font-semibold text-neutral-900">
        <span className={cn('size-2 rounded-full print-exact', HEALTH_DOT[value])} aria-hidden />
        {value}
      </dd>
    </div>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-neutral-300 px-3 py-2 not-first:border-t sm:not-first:border-t-0 sm:not-first:border-l print:not-first:border-t-0 print:not-first:border-l">
      <dt className="text-[11px] text-neutral-500">{label}</dt>
      <dd className="font-semibold text-neutral-900 tabular-nums">{value}</dd>
    </div>
  )
}

function Table({ head, align, children }: { head: string[]; align: ('l' | 'r')[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] border-collapse text-left text-xs print:min-w-0">
        <thead>
          <tr className="border-b border-neutral-300 text-[11px] text-neutral-500">
            {head.map((h, i) => (
              <th key={h} className={cn('py-1.5 pr-2 font-semibold', align[i] === 'r' && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
