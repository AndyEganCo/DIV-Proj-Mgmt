import type { Contact, User } from '@/data/types'
import { useIssueHistory } from './hooks'
import { PersonAvatar, TimeAgo } from './parts'

export function IssueHistory({ issueId, users, contacts }: { issueId: string; users: User[]; contacts: Contact[] }) {
  const { data: history = [], isLoading } = useIssueHistory(issueId)
  if (isLoading) return <p className="py-6 text-center text-sm text-muted-foreground">Loading history</p>
  if (!history.length) return <p className="py-6 text-center text-sm text-muted-foreground">No changes yet.</p>

  return (
    <ol className="relative grid gap-4 before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-border">
      {history.map((h) => {
        const actor = users.find((u) => u.id === h.actorId) ?? contacts.find((c) => c.id === h.actorId)
        const fieldChange = h.summary.startsWith('changed')
        return (
          <li key={h.id} className="relative flex gap-3">
            <PersonAvatar person={actor} className="ring-4 ring-card" />
            <div className="min-w-0 flex-1 pt-1 text-sm">
              <span className="font-semibold">{h.actorName}</span>{' '}
              {fieldChange ? (
                <>
                  changed <span className="font-semibold">{h.fieldLabel}</span>
                  {h.oldText && (
                    <>
                      {' '}
                      from <span className="text-muted-foreground line-through decoration-muted-foreground/60">{h.oldText}</span>
                    </>
                  )}{' '}
                  to <span className="font-semibold">{h.newText ?? 'blank'}</span>
                </>
              ) : (
                <span>{h.summary}</span>
              )}
              <div>
                <TimeAgo at={h.at} />
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
