import { ArrowRight, LayoutGrid, ListChecks } from 'lucide-react'
import { Link } from 'react-router'
import { DivLogo } from '@/components/DivMark'
import { TRACKER_BASE } from './base'

const PATHS = [
  {
    to: TRACKER_BASE,
    icon: ListChecks,
    title: 'Issue tracker',
    cta: 'Open the issue tracker',
    body: 'Log, assign and close project issues. Saved views, filters, a board, and Excel import. Nothing else on screen.',
  },
  {
    to: '/home',
    icon: LayoutGrid,
    title: 'Project Hub',
    cta: 'Open the Project Hub',
    body: 'The full platform: issues, schedule, documents, shipping, closeout and the client portal, with a view for each role.',
  },
] as const

/** /: the first screen after the site password. Pick the issue tracker on its own or the full Project Hub. */
export function StartPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-div-midnight text-white">
      <header className="flex h-14 shrink-0 items-center bg-div-navy px-4 md:px-8">
        <DivLogo />
      </header>
      <main className="flex flex-1 justify-center px-4 py-10 md:py-16">
        <div className="w-full max-w-3xl">
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">Where do you want to start?</h1>
          <p className="mt-2 text-white/70">Both run on the same sample projects. Share either link on its own.</p>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {PATHS.map(({ to, icon: Icon, title, cta, body }) => (
              <Link
                key={to}
                to={to}
                className="group flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-5 transition-colors hover:border-div-blue/60 hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-div-blue focus-visible:outline-none"
              >
                <span className="flex size-9 items-center justify-center rounded-lg bg-div-blue/15 text-div-blue">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="font-display text-lg font-bold">{title}</span>
                <span className="flex-1 text-sm text-white/70">{body}</span>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-div-blue">
                  {cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}
