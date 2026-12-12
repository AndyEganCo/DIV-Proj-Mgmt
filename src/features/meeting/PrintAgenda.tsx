import { DivMark } from '@/components/DivMark'
import type { MeetingAgenda } from '@/data/api'
import { formatDate } from '@/lib/dates'

/**
 * The printed agenda (and Save as PDF). Hidden on screen. Letter paper,
 * landscape friendly, with a navy Diversified band like the website header.
 */
export function PrintAgenda({ agenda }: { agenda: MeetingAgenda }) {
  const { project, stats } = agenda
  return (
    <div className="print-agenda hidden text-[9.5pt] leading-snug text-black print:block" aria-hidden>
      {/* Landscape letter for the agenda only. Later @page rules win, and this one goes away with the page. */}
      <style>{'@page { size: letter landscape; margin: 0.45in; }'}</style>
      <header className="print-exact bg-div-hero mb-4 flex items-center justify-between gap-6 rounded-lg px-5 py-4 text-white">
        <div className="flex items-center gap-3">
          <DivMark className="size-9 text-white" />
          <div className="leading-tight">
            <div className="font-display text-[9pt] font-bold tracking-[0.2em] uppercase">Diversified</div>
            <div className="font-display text-[15pt] font-bold">{project.name}</div>
            <div className="text-[8.5pt] text-white/75">
              {project.code} · {project.number} · {project.clientName}
            </div>
          </div>
        </div>
        <div className="text-right leading-tight">
          <div className="font-display text-[11pt] font-bold">Weekly meeting agenda</div>
          <div className="text-[9pt] text-white/80">{formatDate(agenda.date, 'EEEE, MMMM d, yyyy')}</div>
          {project.pmName && <div className="text-[8.5pt] text-white/70">PM {project.pmName}</div>}
        </div>
      </header>
      <div className="print-exact bg-div-gradient -mt-3 mb-4 h-1 rounded-full" />

      <p className="mb-3 text-[9.5pt]">
        <strong>{stats.total}</strong> items to cover. <strong className="text-div-red">{stats.pastDue} past due</strong>, {stats.dueThisWeek} due in
        the next 7 days, {stats.highPriority} high or critical.
      </p>

      {agenda.groups.length === 0 && <p>No open issues are past due or flagged for the agenda.</p>}

      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b-2 border-black text-[8pt] tracking-wide uppercase">
            <th className="w-[9%] py-1 pr-2">Number</th>
            <th className="w-[44%] py-1 pr-2">Item and next step</th>
            <th className="w-[14%] py-1 pr-2">Assignee</th>
            <th className="w-[10%] py-1 pr-2">Due</th>
            <th className="w-[13%] py-1 pr-2">Status</th>
            <th className="w-[10%] py-1">Past due</th>
          </tr>
        </thead>
        {agenda.groups.map((g) => (
          <tbody key={g.area} className="break-inside-avoid-page">
            <tr className="print-exact bg-div-lavender/60">
              <th colSpan={6} className="px-2 py-1 font-display text-[9.5pt] text-div-navy">
                {g.area}
                <span className="ml-2 font-sans text-[8pt] font-normal">
                  {g.items.length} {g.items.length === 1 ? 'item' : 'items'}
                  {g.pastDue > 0 && `, ${g.pastDue} past due`}
                </span>
              </th>
            </tr>
            {g.items.map((i) => (
              <tr key={i.id} className="break-inside-avoid border-b border-black/15 align-top">
                <td className="py-1 pr-2 tabular-nums">{i.number}</td>
                <td className="py-1 pr-2">
                  <div className="font-semibold">
                    {i.title}
                    {(i.priority === 'Critical' || i.priority === 'High') && <span className="ml-1 font-normal text-black/60">({i.priority})</span>}
                  </div>
                  <div className="text-black/75">{i.nextStep ? `Next: ${i.nextStep}` : 'Next step not set'}</div>
                </td>
                <td className="py-1 pr-2">{i.assigneeName || 'Unassigned'}</td>
                <td className="py-1 pr-2 tabular-nums">{formatDate(i.dueDate, 'MMM d')}</td>
                <td className="py-1 pr-2">{i.status}</td>
                <td className="py-1 font-semibold text-div-red tabular-nums">{(i.pastDueDays ?? 0) > 0 ? `${i.pastDueDays}d` : ''}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      <footer className="mt-3 border-t border-black/20 pt-1.5 text-[7.5pt] text-black/60">
        Diversified Project Hub. Printed {formatDate(agenda.date, 'MMM d, yyyy')}. Open issues that are past due or flagged for the meeting agenda.
      </footer>
    </div>
  )
}
