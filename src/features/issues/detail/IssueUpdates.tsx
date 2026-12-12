import { Send } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { addComment, getCurrentUser } from '@/data/api'
import type { Contact, IssueComment, User } from '@/data/types'
import { cn } from '@/lib/utils'
import { useAction } from './hooks'
import { activeMentionQuery, filterMentionables, insertMention, mentionIdsIn, splitMentions } from './mentions'
import { PersonAvatar, TimeAgo } from './parts'

function CommentBody({ comment, users }: { comment: IssueComment; users: User[] }) {
  const names = comment.mentionIds.map((id) => users.find((u) => u.id === id)?.name ?? '')
  return (
    <p className="text-sm leading-relaxed whitespace-pre-wrap">
      {splitMentions(comment.body, names).map((part, i) =>
        part.mention ? (
          <span key={i} className="rounded bg-div-blue/10 px-0.5 font-semibold text-link">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  )
}

/** Update composer with @mention autocomplete over the project team. */
function Composer({ issueId, team }: { issueId: string; team: User[] }) {
  const me = getCurrentUser()!
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const post = useAction(addComment)

  const mentionable = team.filter((u) => u.id !== me.id)
  const q = dismissed ? null : activeMentionQuery(text, caret)
  const matches = q ? filterMentionables(mentionable, q.query) : []
  const open = matches.length > 0

  const sync = (el: HTMLTextAreaElement) => {
    setText(el.value)
    setCaret(el.selectionStart)
    setActive(0)
    setDismissed(false)
  }

  const pick = (u: User) => {
    if (!q) return
    const r = insertMention(text, q.start, caret, u)
    setText(r.text)
    setCaret(r.caret)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(r.caret, r.caret)
    })
  }

  const submit = () => {
    const body = text.trim()
    if (!body) return
    post.mutate([issueId, body, mentionIdsIn(body, mentionable)], {
      onSuccess: () => {
        setText('')
        setCaret(0)
      },
    })
  }

  return (
    <form
      className="relative rounded-2xl border bg-background p-2 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Textarea
        ref={ref}
        aria-label="Write an update"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        value={text}
        placeholder="Write an update. Type @ to mention someone."
        className="min-h-20 resize-none border-0 bg-transparent p-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
        onChange={(e) => sync(e.target)}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (open) {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => (a + 1) % matches.length)
              return
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => (a - 1 + matches.length) % matches.length)
              return
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              pick(matches[active])
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              setDismissed(true)
              return
            }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            submit()
          }
        }}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Mention someone" className="absolute bottom-full left-2 z-20 mb-1 w-72 max-w-[calc(100%-1rem)] overflow-hidden rounded-2xl border bg-popover p-1 shadow-lg">
          {matches.map((u, i) => (
            <li
              key={u.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(u)
              }}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm', i === active && 'bg-accent text-accent-foreground')}
            >
              <PersonAvatar person={u} className="size-6 text-[10px]" />
              <span className="flex-1 truncate font-medium">{u.name}</span>
              <span className="truncate text-xs text-muted-foreground">{u.title}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2 px-2 pt-1">
        <span className="hidden text-xs text-muted-foreground sm:inline">Ctrl Enter to post. Mentioned people get a notice.</span>
        <Button type="submit" variant="solid" size="sm" disabled={!text.trim() || post.isPending} className="ml-auto">
          <Send /> Post update
        </Button>
      </div>
    </form>
  )
}

export function IssueUpdates({ issueId, comments, team, users, contacts }: { issueId: string; comments: IssueComment[]; team: User[]; users: User[]; contacts: Contact[] }) {
  return (
    <div className="grid gap-4">
      {comments.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No updates yet. Post the first one below.</p>
      ) : (
        <ol className="grid gap-4">
          {comments.map((c) => {
            const author = users.find((u) => u.id === c.authorId) ?? contacts.find((x) => x.id === c.authorId)
            const completed = c.body.startsWith('Closed as complete:')
            return (
              <li key={c.id} className="flex gap-3">
                <PersonAvatar person={author} />
                <div className={cn('min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-muted/60 px-4 py-3', completed && 'border-l-4 border-div-capri bg-div-capri/10')}>
                  <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold">{author?.name ?? 'Unknown'}</span>
                    <TimeAgo at={c.createdAt} />
                  </div>
                  <CommentBody comment={c} users={users} />
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <Composer issueId={issueId} team={team} />
    </div>
  )
}
