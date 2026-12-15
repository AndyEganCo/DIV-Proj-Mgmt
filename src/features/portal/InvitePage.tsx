import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { DivLogo } from '@/components/DivMark'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { acceptInvite, getInvite, sendInviteCode } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { projectRefOf } from '@/lib/projectRef'

/** Demo stand in for the inbox: the code the email would carry. */
export function DemoCodeNote({ code }: { code: string }) {
  return (
    <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
      Demo: the email would carry this code. <span className="font-mono text-sm font-semibold text-foreground">{code}</span>
    </p>
  )
}

/** /invite/:token, outside the app chrome and before sign in. */
export function InvitePage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => getInvite(token), retry: false })
  const [demoCode, setDemoCode] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const send = useMutation({
    mutationFn: () => sendInviteCode(token),
    onSuccess: (r) => {
      setDemoCode(r.demoCode)
      if (!name && invite.data) setName(invite.data.name)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
  const accept = useMutation({
    mutationFn: () => acceptInvite(token, { code, name, title }),
    onSuccess: async (r) => {
      await queryClient.resetQueries()
      toast.success('You are in. Welcome to the project.')
      navigate(`/portal/projects/${projectRefOf(r.projectId)}`, { replace: true })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })

  const i = invite.data
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <header className="flex h-14 shrink-0 items-center bg-div-navy px-4 text-white md:px-8">
        <DivLogo product="Client portal" />
      </header>
      <main className="flex flex-1 justify-center px-4 py-10">
        <Card className="h-fit w-full max-w-md gap-4 p-5 sm:p-6">
          {invite.isLoading ? (
            <Skeleton className="h-48 rounded-lg" />
          ) : !i ? (
            <>
              <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">This invite link is not valid</h1>
              <p className="text-sm text-muted-foreground">Ask your Diversified project manager to send a new one.</p>
            </>
          ) : i.status !== 'pending' ? (
            <>
              <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">
                {i.status === 'accepted' ? 'This invite was already used' : i.status === 'expired' ? 'This invite has expired' : 'This invite was cancelled'}
              </h1>
              <p className="text-sm text-muted-foreground">
                {i.status === 'accepted' ? 'Sign in with your email and a one time code.' : `Ask ${i.inviterName} to send a new one.`}
              </p>
              <Button asChild variant="outline" className="w-fit">
                <Link to="/sign-in">Go to sign in</Link>
              </Button>
            </>
          ) : (
            <>
              <div>
                <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{i.audience === 'client' ? 'Client access' : 'Contractor access'}</div>
                <h1 className="mt-1 font-display text-xl font-bold text-div-navy dark:text-white">
                  {i.inviterName} invited you to {i.projects.map((p) => p.name).join(', ')}
                </h1>
                {i.projects[0] && (
                  <p className="mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="size-3.5" /> {i.projects[0].siteAddress}
                  </p>
                )}
              </div>
              {i.message && <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">"{i.message}"</p>}
              <p className="text-sm text-muted-foreground">
                {i.audience === 'client'
                  ? 'Follow progress, see photos from the site, answer questions and sign off, all in one place.'
                  : 'See the schedule, the current drawings and the items assigned to your crew.'}
              </p>
              {!demoCode && !i.codeSent ? (
                <div className="grid gap-2">
                  <div className="text-sm">
                    We will send a one time code to <span className="font-medium">{i.email}</span>.
                  </div>
                  <Button onClick={() => send.mutate()} disabled={send.isPending}>
                    Email me a code
                  </Button>
                </div>
              ) : (
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    accept.mutate()
                  }}
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="inv-code">Code from the email to {i.email}</Label>
                    <Input id="inv-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="font-mono tracking-widest" />
                  </div>
                  {demoCode && <DemoCodeNote code={demoCode} />}
                  <div className="grid gap-1.5">
                    <Label htmlFor="inv-your-name">Your name</Label>
                    <Input id="inv-your-name" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="inv-title">Your role</Label>
                    <Input id="inv-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={i.audience === 'client' ? 'Facilities manager' : 'Foreman'} />
                  </div>
                  <Button type="submit" disabled={accept.isPending || code.trim().length < 6 || !name.trim()}>
                    Join the project
                  </Button>
                  <button type="button" onClick={() => send.mutate()} className="text-left text-xs text-link hover:underline">
                    Send a new code
                  </button>
                </form>
              )}
              <p className="text-xs text-muted-foreground">Link works until {formatDate(i.expiresAt.slice(0, 10))}. No password and no Microsoft account needed.</p>
            </>
          )}
        </Card>
      </main>
    </div>
  )
}
