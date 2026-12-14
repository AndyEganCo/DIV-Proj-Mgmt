import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ArrowRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { DivLogo } from '@/components/DivMark'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DEMO_PERSONAS, finishEmailSignIn, listUsers, signInAs, startEmailSignIn, type EmailSignInStart } from '@/data/api'
import { StartTourButton } from '@/features/tour/StartTourButton'
import { setTourStep } from '@/features/tour/state'

/** Clients and contractors: email, then a one time code. Div addresses are sent to Microsoft. */
function GuestSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<EmailSignInStart | null>(null)
  const start = useMutation({
    mutationFn: () => startEmailSignIn(email),
    onSuccess: setStep,
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
  const finish = useMutation({
    mutationFn: async () => {
      setTourStep(null)
      await finishEmailSignIn(email, code)
    },
    onSuccess: onSignedIn,
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
  const field = 'border-white/20 bg-white/[0.06] text-white placeholder:text-white/40'
  return (
    <div className="border-t border-white/10 pt-4">
      <div className="text-sm font-semibold">Client or contractor</div>
      <p className="text-xs text-white/50">Use the email your project manager invited. We send a code, no password.</p>
      {step?.kind === 'code' ? (
        <form
          className="mt-2 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            finish.mutate()
          }}
        >
          <label htmlFor="guest-code" className="text-xs text-white/70">
            Code sent to {email}
          </label>
          <div className="flex gap-2">
            <Input id="guest-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={`${field} font-mono tracking-widest`} />
            <Button type="submit" disabled={code.trim().length < 6 || finish.isPending}>
              Sign in
            </Button>
          </div>
          <p className="text-xs text-white/50">
            Demo: the email would carry <span className="font-mono font-semibold text-white">{step.demoCode}</span>
          </p>
        </form>
      ) : (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            start.mutate()
          }}
        >
          <Input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className={field} />
          <Button type="submit" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white" disabled={!email.trim() || start.isPending}>
            Email me a code
          </Button>
        </form>
      )}
      {step?.kind === 'microsoft' && <p className="mt-2 text-xs text-div-orange">That is a Diversified address. Use Sign in with Microsoft.</p>}
      {step?.kind === 'unknown' && <p className="mt-2 text-xs text-div-orange">We have no portal access for that address. Ask your Diversified project manager for an invite.</p>}
    </div>
  )
}

export function SignInPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const from = (location.state as { from?: string } | null)?.from ?? '/home'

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
          {DEMO_PERSONAS.map((p, n) => {
            const u = users.find((x) => x.id === p.userId)
            if (!u) return null
            return (
              <div key={p.userId} className="contents">
                {p.client && !DEMO_PERSONAS[n - 1]?.client && (
                  <div className="mt-4 text-[11px] font-semibold tracking-wider text-white/50 uppercase">Portal view, invited from outside Diversified</div>
                )}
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
        <div className="mt-8 grid gap-4 rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div>
            <div className="text-sm font-semibold">Diversified team</div>
            <Button variant="outline" className="mt-2 border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white" disabled>
              Sign in with Microsoft
            </Button>
            <p className="mt-1.5 text-xs text-white/50">onediversified.com accounts only. Comes with IT approval.</p>
          </div>
          <GuestSignIn onSignedIn={() => navigate('/portal', { replace: true })} />
        </div>
        </div>
      </div>
    </div>
  )
}
