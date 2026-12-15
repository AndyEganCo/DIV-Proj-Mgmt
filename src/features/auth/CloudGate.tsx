import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react'
import { toast } from 'sonner'
import { DivLogo, DivMark } from '@/components/DivMark'
import { BetaBadge } from '@/components/BetaBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/PasswordInput'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { PageOutline } from '@/components/PageOutline'
import {
  clearCloudError,
  cloudConfigured,
  confirmEmailLink,
  changeMyPassword,
  cloudSignOut,
  getCloudState,
  isSettingPassword,
  markSettingPassword,
  PASSWORD_MIN,
  passwordProblem,
  readConfirmLink,
  sendPasswordSetupLink,
  sendSignInLink,
  signInWithPassword,
  startCloud,
  subscribeCloud,
  subscribeSettingPassword,
  verifyPasswordSetupCode,
  verifySignInCode,
  type ConfirmType,
} from '@/data/api'
import { OutsideApp } from '@/features/portal/outside/OutsideApp'

/**
 * On the beta with Supabase, the app renders as soon as the signed in person is known; each page
 * then fills in behind its own placeholders while the projects load. Before that (a fraction of a
 * second) the page outline shows, never a full page loading message. Everywhere else (demo,
 * tests, local beta) it is a plain pass through.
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
  const settingPassword = useSyncExternalStore(subscribeSettingPassword, isSettingPassword)
  // People outside Diversified get only the portal, never the staff app
  if (state.status === 'ready' && state.outside && !settingPassword) return <OutsideApp />
  if (state.status === 'ready' && !settingPassword) return <>{children}</>
  if ((state.status === 'starting' || state.status === 'loading') && !settingPassword) return <AppOutline />
  return (
    <Shell>
      {settingPassword && state.status !== 'signed-out' ? (
        <SetNewPassword email={state.email ?? ''} />
      ) : state.status === 'signed-out' && confirmLink ? (
        <ConfirmLink {...confirmLink} />
      ) : state.status === 'signed-out' && portalPath(window.location.pathname) ? (
        <PortalSignIn initialEmail={emailFromLink(window.location.search)} />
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
          <Skeleton className="h-4 w-40" />
        </div>
      )}
    </Shell>
  )
}

/** The top bar and a page outline, shown for the moment before the signed in person is known. */
export function AppOutline() {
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
      <main className="mx-auto w-full max-w-screen-2xl flex-1 px-4 py-6 md:px-8 md:py-8">
        <PageOutline />
      </main>
    </div>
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

/** The link in a client or contractor invite opens /portal, which asks for a code, never a password. */
export const portalPath = (pathname: string) => pathname === '/portal' || pathname.startsWith('/portal/')

/** The invite link carries the invited address (?email=) so the form is filled in. Anything else is ignored. */
export function emailFromLink(search: string): string {
  const email = (new URLSearchParams(search).get('email') ?? '').trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

/** Sign in for clients and contractors: their email, then a one time code. No password. */
export function PortalSignIn({ initialEmail = '' }: { initialEmail?: string }) {
  const id = useId()
  const [email, setEmail] = useState(initialEmail)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [staff, setStaff] = useState(false)
  const send = useMutation({
    mutationFn: () => sendSignInLink(email),
    onSuccess: () => setSentTo(email.trim().toLowerCase()),
  })
  if (staff) return <SignInForm />
  if (sentTo) return <CheckEmail email={sentTo} onBack={() => setSentTo(null)} />
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate()
      }}
    >
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Sign in to your project</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the email address your Diversified team invited. We email you a 6 digit code to sign in. There is no password to set.
        </p>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-email`} className="text-sm font-medium">
          Email
        </label>
        <Input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
        />
      </div>
      {send.error && (
        <p role="alert" className="text-sm text-div-red">
          {send.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="w-fit" disabled={send.isPending || !email.trim()}>
          {send.isPending && <Spinner />}
          Email me a code
        </Button>
        <Button type="button" variant="link" className="h-auto p-0 text-div-blue-deep dark:text-div-blue" onClick={() => setStaff(true)}>
          Diversified staff sign in
        </Button>
      </div>
    </form>
  )
}

export function SignInForm() {
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)
  const signIn = useMutation({ mutationFn: () => signInWithPassword(email, password) })
  const send = useMutation({
    mutationFn: () => sendSignInLink(email),
    onSuccess: () => setSentTo(email.trim().toLowerCase()),
  })
  if (sentTo) return <CheckEmail email={sentTo} onBack={() => setSentTo(null)} />
  if (resetting) return <ResetPasswordForm initialEmail={email} onBack={() => setResetting(false)} />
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
        <p className="mt-1 text-sm text-muted-foreground">
          Diversified staff: use your work email and your Project Hub password. Clients and contractors: enter your email and choose Email me a sign in code.
        </p>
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
          placeholder="you@company.com"
        />
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={`${id}-password`} className="text-sm font-medium">
            Password
          </label>
          <button type="button" className="text-sm text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => setResetting(true)}>
            Set or reset password
          </button>
        </div>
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
          Email me a sign in code instead
        </Button>
      </div>
    </form>
  )
}

const outlineOnDark = 'w-fit'

const CONFIRM_COPY: Record<ConfirmType, { title: string; body: string; action: string }> = {
  email: { title: 'Sign in to Project Hub', body: 'Press the button to finish signing in on this device.', action: 'Sign in' },
  invite: { title: 'Accept your invite', body: 'Press the button to accept your invite and sign in. You can set a password after.', action: 'Accept invite' },
  email_change: { title: 'Confirm your new email', body: 'Press the button to confirm your new sign in email address.', action: 'Confirm email' },
  recovery: { title: 'Set your password', body: 'Press the button to continue. You choose your new password on the next screen.', action: 'Continue' },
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
export function CheckEmail({ email, onBack, kind = 'sign-in' }: { email: string; onBack: () => void; kind?: 'sign-in' | 'password' }) {
  const id = useId()
  const [code, setCode] = useState('')
  const verify = useMutation({ mutationFn: () => (kind === 'password' ? verifyPasswordSetupCode(email, code) : verifySignInCode(email, code)) })
  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Check your email</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {kind === 'password'
            ? `If ${email} has access, an email to set your password is on its way. Press the button in it, or enter its code here. Both work once and expire within the hour.`
            : `If ${email} has access, a sign in email is on its way. Press the button in it, or enter its code here. Both work once and expire within the hour.`}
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
            {kind === 'password' ? 'Continue with code' : 'Sign in with code'}
          </Button>
          <Button type="button" variant="outline" className={outlineOnDark} onClick={onBack}>
            Use another address
          </Button>
        </div>
      </form>
    </div>
  )
}

/** Asks for the email to send a set password link to. The same for a first password and a forgotten one. */
export function ResetPasswordForm({ initialEmail = '', onBack }: { initialEmail?: string; onBack: () => void }) {
  const id = useId()
  const [email, setEmail] = useState(initialEmail)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const send = useMutation({
    mutationFn: () => sendPasswordSetupLink(email),
    onSuccess: () => setSentTo(email.trim().toLowerCase()),
  })
  if (sentTo) return <CheckEmail kind="password" email={sentTo} onBack={() => setSentTo(null)} />
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate()
      }}
    >
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Set or reset your password</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          First time here, or forgot your password? Enter your work email. If it has access, we email you a link and code to set a new password.
        </p>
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
      {send.error && (
        <p role="alert" className="text-sm text-div-red">
          {send.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="w-fit" disabled={send.isPending || !email.trim()}>
          {send.isPending && <Spinner />}
          Email me a link
        </Button>
        <Button type="button" variant="outline" className={outlineOnDark} onClick={onBack}>
          Back to sign in
        </Button>
      </div>
    </form>
  )
}

/** After a set password link or code: the person is signed in and picks a password before the app opens. */
export function SetNewPassword({ email }: { email: string }) {
  const id = useId()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: () => changeMyPassword(password),
    onSuccess: () => {
      toast.success('Password set. Use it next time you sign in.')
      markSettingPassword(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not save the password'),
  })
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const problem = password !== again ? 'The two passwords do not match.' : passwordProblem(password, email)
        setError(problem)
        if (!problem) save.mutate()
      }}
    >
      <div>
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">Choose a password</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {email ? `For ${email}. ` : ''}At least {PASSWORD_MIN} characters, with lowercase and uppercase letters, a number and a symbol.
        </p>
      </div>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-new`} className="text-sm font-medium">
          New password
        </label>
        <PasswordInput id={`${id}-new`} autoComplete="new-password" maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-again`} className="text-sm font-medium">
          Type it again
        </label>
        <PasswordInput id={`${id}-again`} autoComplete="new-password" maxLength={72} value={again} onChange={(e) => setAgain(e.target.value)} required />
      </div>
      {error && (
        <p role="alert" className="text-sm text-div-red">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="w-fit" disabled={save.isPending || save.isSuccess}>
          {save.isPending && <Spinner />}
          Save password
        </Button>
        <Button type="button" variant="outline" className={outlineOnDark} disabled={save.isPending} onClick={() => void cloudSignOut()}>
          Cancel and sign out
        </Button>
      </div>
    </form>
  )
}
