import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react'
import { toast } from 'sonner'
import { DivLogo, DivMark } from '@/components/DivMark'
import { BetaBadge } from '@/components/BetaBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/PasswordInput'
import { Spinner } from '@/components/ui/spinner'
import {
  clearCloudError,
  cloudConfigured,
  confirmEmailLink,
  getCloudState,
  readConfirmLink,
  sendSignInLink,
  signInWithPassword,
  startCloud,
  subscribeCloud,
  verifySignInCode,
  type ConfirmType,
} from '@/data/api'
import { OutsideApp } from '@/features/portal/outside/OutsideApp'

/**
 * On the beta with Supabase, nothing of the app renders until the person has signed in with an
 * email link and their projects have loaded. Everywhere else (demo, tests, local beta) it is a
 * plain pass through.
 */
export function CloudGate({ children }: { children: ReactNode }) {
  if (!cloudConfigured()) return <>{children}</>
  return <Gate>{children}</Gate>
}

function Gate({ children }: { children: ReactNode }) {
  useEffect(() => startCloud(), [])
  const state = useSyncExternalStore(subscribeCloud, getCloudState)
  useEffect(() => {
    if (state.status === 'ready' && state.error) {
      toast.error(state.error)
      clearCloudError()
    }
  }, [state.status, state.error])
  const [confirmLink] = useState(() => readConfirmLink(window.location.href))
  // People outside Diversified get only the portal, never the staff app
  if (state.status === 'ready' && state.outside) return <OutsideApp />
  if (state.status === 'ready') return <>{children}</>
  return (
    <Shell>
      {state.status === 'signed-out' && confirmLink ? (
        <ConfirmLink {...confirmLink} />
      ) : state.status === 'signed-out' ? (
        <SignInForm />
      ) : state.status === 'error' ? (
        <div className="grid gap-3">
          <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Could not load your projects</h1>
          <p className="text-sm text-muted-foreground">{state.error ?? 'Check your connection, then try again.'}</p>
          <Button className="w-fit" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-muted-foreground" role="status">
          <Spinner /> Loading your projects
        </div>
      )}
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="bg-sidebar flex h-14 shrink-0 items-center gap-2 px-4 text-white md:px-6">
        <DivLogo product="Project Hub" className="max-sm:hidden" />
        <span className="flex items-center gap-2 sm:hidden">
          <DivMark className="size-7" />
          <span className="font-display text-sm font-bold whitespace-nowrap">Project Hub</span>
        </span>
        <BetaBadge />
      </header>
      <main className="flex flex-1 justify-center px-4 py-10 md:py-16">
        <div className="h-fit w-full max-w-md rounded-xl border bg-card p-5 text-card-foreground sm:p-6">{children}</div>
      </main>
    </div>
  )
}

export function SignInForm() {
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const signIn = useMutation({ mutationFn: () => signInWithPassword(email, password) })
  const send = useMutation({
    mutationFn: () => sendSignInLink(email),
    onSuccess: () => setSentTo(email.trim().toLowerCase()),
  })
  if (sentTo) return <CheckEmail email={sentTo} onBack={() => setSentTo(null)} />
  const error = signIn.error ?? send.error
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        send.reset()
        signIn.mutate()
      }}
    >
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Sign in</h1>
        <p className="mt-1 text-sm text-muted-foreground">Use your work email and the password your admin gave you. Ask your admin if you need access.</p>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-email`} className="text-sm font-medium">
          Email
        </label>
        <Input
          id={`${id}-email`}
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@onediversified.com"
        />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-password`} className="text-sm font-medium">
          Password
        </label>
        <PasswordInput
          id={`${id}-password`}
          autoComplete="current-password"
          maxLength={200}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-div-red">
          {error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="w-fit" disabled={signIn.isPending || signIn.isSuccess || !password}>
          {(signIn.isPending || signIn.isSuccess) && <Spinner />}
          Sign in
        </Button>
        <Button
          type="button"
          variant="link"
          className="h-auto p-0 text-div-blue-deep dark:text-div-blue"
          disabled={send.isPending || !email.trim()}
          onClick={() => {
            signIn.reset()
            send.mutate()
          }}
        >
          Email me a sign in link instead
        </Button>
      </div>
    </form>
  )
}

const outlineOnDark = 'w-fit'

const CONFIRM_COPY: Record<ConfirmType, { title: string; body: string; action: string }> = {
  email: { title: 'Sign in to Project Hub', body: 'Press the button to finish signing in on this device.', action: 'Sign in' },
  invite: { title: 'Accept your invite', body: 'Press the button to accept your invite and sign in. There is no password to set.', action: 'Accept invite' },
  email_change: { title: 'Confirm your new email', body: 'Press the button to confirm your new sign in email address.', action: 'Confirm email' },
}

/**
 * The page links in our emails open. It signs in only when the person presses the button, so a
 * mail scanner that opens the link (Outlook Safe Links does) cannot use it up.
 */
export function ConfirmLink({ tokenHash, type }: { tokenHash: string; type: ConfirmType }) {
  const copy = CONFIRM_COPY[type]
  const confirm = useMutation({
    mutationFn: () => confirmEmailLink(tokenHash, type),
    onSuccess: () => window.history.replaceState(null, '', '/'),
  })
  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{copy.body}</p>
      </div>
      {confirm.error && (
        <p role="alert" className="text-sm text-div-red">
          {confirm.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="w-fit" disabled={confirm.isPending || confirm.isSuccess} onClick={() => confirm.mutate()}>
          {confirm.isPending || confirm.isSuccess ? <Spinner /> : null}
          {copy.action}
        </Button>
        {confirm.error && (
          <Button variant="outline" className={outlineOnDark} onClick={() => window.location.assign('/')}>
            Send a new link
          </Button>
        )}
      </div>
    </div>
  )
}

/** After the email is sent: open the link, or type the code (handy when the email is on a phone). */
export function CheckEmail({ email, onBack }: { email: string; onBack: () => void }) {
  const id = useId()
  const [code, setCode] = useState('')
  const verify = useMutation({ mutationFn: () => verifySignInCode(email, code) })
  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Check your email</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          If {email} has access, a sign in email is on its way. Press the button in it, or enter its code here. Both work once and expire within the hour.
        </p>
      </div>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          verify.mutate()
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-code`} className="text-sm font-medium">
            Code
          </label>
          <Input
            id={`${id}-code`}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-40 font-mono text-lg tracking-[0.3em]"
            placeholder="000000"
          />
        </div>
        {verify.error && (
          <p role="alert" className="text-sm text-div-red">
            {verify.error.message}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="w-fit" disabled={verify.isPending || verify.isSuccess || !code.trim()}>
            Sign in with code
          </Button>
          <Button type="button" variant="outline" className={outlineOnDark} onClick={onBack}>
            Use another address
          </Button>
        </div>
      </form>
    </div>
  )
}
