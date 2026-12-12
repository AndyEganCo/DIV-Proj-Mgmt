import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { DivMark } from '@/components/DivMark'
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
    <div className="bg-div-hero relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 -right-40 size-[36rem] rounded-full opacity-40"
        style={{ background: 'conic-gradient(from 200deg, #00ABFA, #0762C8, #E4002B, #00ABFA)', mask: 'radial-gradient(circle, transparent 62%, black 63%)' }}
      />
      <div className="relative w-full max-w-xl">
        <div className="mb-8 flex items-center gap-3">
          <DivMark className="size-10" />
          <span className="font-display text-lg font-bold">Diversified Project Hub</span>
        </div>
        <h1 className="font-display text-4xl leading-tight font-bold md:text-5xl">
          Every project. <span className="text-div-blue">One place.</span>
        </h1>
        <p className="mt-3 text-white/70">
          Issues, people, documents and shipping for every Diversified job. Microsoft sign in comes with IT approval. For this demo, pick who you want to be.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <StartTourButton />
          <span className="text-sm text-white/60">Seven steps, about ten minutes. Or pick a person below and explore.</span>
        </div>
        <div className="mt-6 grid gap-3">
          {DEMO_PERSONAS.map((p) => {
            const u = users.find((x) => x.id === p.userId)
            if (!u) return null
            return (
              <div key={p.userId} className="contents">
                {p.client && <div className="mt-3 text-xs font-semibold tracking-wider text-white/50 uppercase">Client view</div>}
                <button
                  onClick={() => go(p.userId)}
                  className="group flex items-center gap-4 rounded-2xl bg-white/5 p-4 text-left ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-div-blue"
                >
                  <UserAvatar user={u} className="size-10 text-sm" />
                  <div className="flex-1">
                    <div className="font-semibold">{u.name}</div>
                    <div className="text-sm text-white/60">{p.blurb}</div>
                  </div>
                  <ArrowRight className="size-4 text-white/40 transition group-hover:translate-x-1 group-hover:text-div-blue" />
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
  )
}
