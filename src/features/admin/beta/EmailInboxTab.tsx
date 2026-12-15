import { useState } from 'react'
import { toast } from 'sonner'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PROJECTS_INBOX, type ProjectEmail } from '@/data/api'
import { useFileInboxEmail, useInboxEmails, useSetEmailStatus } from '@/features/purchase-orders/emailHooks'
import { useProjects } from '@/features/projects/hooks'
import { formatDateTime } from '@/lib/dates'

/** Forwarded emails with no project number in the subject, or one the hub does not know. */
export function EmailInboxTab() {
  const { data, isLoading, error } = useInboxEmails()
  const open = (data ?? []).filter((e) => e.status === 'new')
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Email inbox</CardTitle>
        <CardDescription>
          Emails forwarded to {PROJECTS_INBOX} that did not name a project the hub knows. File each one under its project, where the team sees it on the Shipping tab, or dismiss it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-32 rounded-lg" />
        ) : error ? (
          <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
        ) : open.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to file.</p>
        ) : (
          <ul aria-label="Emails to file" className="divide-y rounded-lg border">
            {open.map((e) => (
              <InboxRow key={e.id} email={e} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function InboxRow({ email }: { email: ProjectEmail }) {
  const { data: projects = [] } = useProjects()
  const [projectId, setProjectId] = useState(() => projects.find((p) => p.code === email.project_ref)?.id ?? '')
  const file = useFileInboxEmail()
  const status = useSetEmailStatus()
  const [show, setShow] = useState(false)
  return (
    <li className="grid gap-2 px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:underline" onClick={() => setShow((s) => !s)} aria-expanded={show}>
          {email.subject || '(no subject)'}
        </button>
        <span className="text-xs text-muted-foreground">
          {email.from_name}, {formatDateTime(email.received_at)}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">
        {email.project_ref ? `Subject names ${email.project_ref}, which is not in the hub.` : 'No project number in the subject.'}
        {email.attachments.length > 0 && ` ${email.attachments.length} ${email.attachments.length === 1 ? 'attachment' : 'attachments'}.`}
      </div>
      {show && <div className="max-h-60 overflow-y-auto rounded-lg border bg-muted/30 p-2 text-xs whitespace-pre-wrap">{email.body_text || 'No text.'}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <SearchSelect aria-label="Project" className="w-72 max-w-full" size="sm" value={projectId} placeholder="Pick the project" onValueChange={setProjectId}>
          {projects.map((p) => (
            <SearchSelectOption key={p.id} value={p.id}>
              {`${p.code} ${p.name}`}
            </SearchSelectOption>
          ))}
        </SearchSelect>
        <Button
          size="sm"
          variant="outline"
          disabled={!projectId || file.isPending}
          onClick={() =>
            file.mutate(
              { id: email.id, projectId },
              { onSuccess: () => toast.success('Filed under the project'), onError: (e) => toast.error(e.message) },
            )
          }
        >
          File
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={status.isPending}
          onClick={() => status.mutate({ id: email.id, status: 'dismissed' }, { onSuccess: () => toast.success('Dismissed'), onError: (e) => toast.error(e.message) })}
        >
          Dismiss
        </Button>
      </div>
    </li>
  )
}
