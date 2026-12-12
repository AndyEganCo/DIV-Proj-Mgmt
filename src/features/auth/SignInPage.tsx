import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { DivLogo } from '@/components/DivMark'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { DEMO_PERSONAS, listUsers, signInAs } from '@/data/api'
import { StartTourButton } from '@/features/tour/StartTourButton'
import { setTourStep } from '@/features/tour/state'

export function SignInPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const go = async (userId: string) => {
    setTourStep(null)
    await signInAs(userId)
    navigate(from, { replace: true })
  }

  return (
    <div className="flex min-h-dvh flex-col bg-div-midnight text-white">
      <header className="flex h-14 shrink-0 items-center bg-div-navy px-4 md:px-8">
        <DivLogo product="Project Hub" />
      </header>
      <div className="relative flex flex-1 justify-center overflow-hidden px-4 py-10 md:py-16">
        {/* The website's ring, used once as an accent */}
        <div
          aria-hidden
          className="bg-div-ring pointer-events-none absolute top-1/2 -right-56 hidden size-[34rem] -translate-y-1/2 rounded-full opacity-70 lg:block"
          style={{ mask: 'radial-gradient(circle, transparent 60.5%, black 61%)' }}
        />
        <div className="relative w-full max-w-xl">
        <h1 className="font-display text-3xl leading-tight font-bold tracking-tight md:text-4xl">Every project in one place</h1>
        <p className="mt-3 text-white/70">
          Issues, people, documents and shipping for every Diversified job. Microsoft sign in comes with IT approval. For this demo, pick who you want to be.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <StartTourButton />
          <span className="text-sm text-white/60">Ten steps, about ten minutes. Or pick a person below and explore.</span>
        </div>
        <div className="mt-8 grid gap-2">
          {DEMO_PERSONAS.map((p) => {
            const u = users.find((x) => x.id === p.userId)
            if (!u) return null
            return (
              <div key={p.userId} className="contents">
                {p.client && <div className="mt-4 text-[11px] font-semibold tracking-wider text-white/50 uppercase">Client view</div>}
                <button
                  onClick={() => go(p.userId)}
                  className="group flex items-center gap-4 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3 text-left transition-colors hover:border-div-blue/60 hover:bg-white/[0.07]"
                >
                  <UserAvatar user={u} className="size-10 text-sm" />
                  <div className="flex-1">
                    <div className="font-semibold">{u.name}</div>
                    <div className="text-sm text-white/60">{p.blurb}</div>
                  </div>
                  <ArrowRight className="size-4 text-white/40 transition-colors group-hover:text-div-blue" />
                </button>
              </div>
            )
          })}
        </div>
        <Button variant="link" className="mt-6 px-0 text-white/50" disabled>
          Sign in with Microsoft (coming with IT approval)
        </Button>
        </div>
      </div>
    </div>
  )
}
