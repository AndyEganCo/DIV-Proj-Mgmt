import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { EMAIL_EVENTS, getCurrentUser, getMyEmailPrefs, saveMyEmailPrefs, type EmailPrefs } from '@/data/api'
import { cn } from '@/lib/utils'

const KEY = ['email-prefs', 'mine']

/** Each person picks which issue emails they get. Changes save as they flip a switch. */
export function EmailSettingsPage() {
  const qc = useQueryClient()
  const prefs = useQuery({ queryKey: KEY, queryFn: () => getMyEmailPrefs() })
  const me = getCurrentUser()
  const save = useMutation({
    mutationFn: (next: EmailPrefs) => saveMyEmailPrefs(next),
    onMutate: async (next) => {
      const before = qc.getQueryData<EmailPrefs>(KEY)
      qc.setQueryData(KEY, next)
      return { before }
    },
    onSuccess: (saved) => {
      qc.setQueryData(KEY, saved)
      toast.success('Email settings saved')
    },
    onError: (e, _next, ctx) => {
      if (ctx?.before) qc.setQueryData(KEY, ctx.before)
      toast.error(e instanceof Error ? e.message : 'Could not save your email settings')
    },
  })

  const p = prefs.data
  const set = (patch: Partial<EmailPrefs>) => p && save.mutate({ ...p, ...patch })

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <PageHeader title="Email notifications" description={me?.email ? `Issue emails go to ${me.email}.` : 'Choose which issue emails you get.'} />
      {prefs.isError ? (
        <Card className="p-4 text-sm text-muted-foreground">Could not load your email settings. Refresh to try again.</Card>
      ) : !p ? (
        <Skeleton className="h-72 rounded-xl" />
      ) : (
        <Card className="gap-0 divide-y p-0">
          <label className="flex cursor-pointer items-center gap-4 p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Email me about issues</div>
              <div className="text-xs text-muted-foreground">Turn this off to stop all issue emails. You still see everything in Project Hub.</div>
            </div>
            <Switch checked={p.enabled} onCheckedChange={(v) => set({ enabled: v })} aria-label="Email me about issues" />
          </label>
          {EMAIL_EVENTS.map((e) => (
            <label key={e.key} className={cn('flex cursor-pointer items-center gap-4 p-4 pl-6', !p.enabled && 'cursor-default opacity-50')}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{e.label}</div>
                <div className="text-xs text-muted-foreground">{e.hint}</div>
              </div>
              <Switch checked={p.enabled && p[e.key]} disabled={!p.enabled} onCheckedChange={(v) => set({ [e.key]: v })} aria-label={e.label} />
            </label>
          ))}
        </Card>
      )}
      <p className="text-xs text-muted-foreground">You never get an email about your own changes, or about projects you are not on.</p>
    </div>
  )
}
