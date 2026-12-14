import { Reply, Send } from 'lucide-react'
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { addComment, getCurrentUser } from '@/data/api'
import type { Contact, IssueComment, User } from '@/data/types'
import { cn } from '@/lib/utils'
import { useAction } from './hooks'
import { issuePeopleChoices } from '../people'
import { activeMentionQuery, insertMention, mentionIdsIn, mentionLabels, mentionSuggestions, splitMentions } from './mentions'
import { PersonAvatar, TimeAgo } from './parts'

function CommentBody({ comment, users }: { comment: IssueComment; users: User[] }) {
  // A mention may have been cut back to the first name, so every shortened form counts
  const labels = comment.mentionIds.flatMap((id) => mentionLabels(users.find((u) => u.id === id)?.name ?? ''))
  return (
    <p className="text-sm leading-relaxed whitespace-pre-wrap">
      {splitMentions(comment.body, labels).map((part, i) =>
        part.mention ? (
          <span key={i} className="rounded-md bg-div-blue/15 px-1 font-semibold text-link">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  )
}

/** Update or reply composer with @mention autocomplete: the project team first, then anyone at Diversified. */
function Composer({
  issueId,
  team,
  others,
  clientVisible = false,
  parentId,
  autoFocus = false,
  onDone,
}: {
  issueId: string
  team: User[]
  others: User[]
  clientVisible?: boolean
  /** Set when this composer answers an update */
  parentId?: string
  autoFocus?: boolean
  /** Called after a reply posts, or when it is cancelled */
  onDone?: () => void
}) {
  const me = getCurrentUser()!
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [share, setShare] = useState(false)
  // People picked from the list: they stay tagged even if their name is cut back to "@First"
  const [picked, setPicked] = useState<User[]>([])
  const ref = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const post = useAction(addComment)
  const reply = !!parentId

  const teamPeople = team.filter((u) => u.id !== me.id)
  const otherPeople = others.filter((u) => u.id !== me.id)
  const q = dismissed ? null : activeMentionQuery(text, caret)
  const matches = q ? mentionSuggestions(teamPeople, otherPeople, q.query) : []
  const open = matches.length > 0
  // What to color in the box: picked people (full or shortened name) and anyone typed out in full
  const highlight = [...picked.flatMap((u) => mentionLabels(u.name)), ...[...teamPeople, ...otherPeople].map((u) => u.name)]

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const sync = (el: HTMLTextAreaElement) => {
    setText(el.value)
    setCaret(el.selectionStart)
    setActive(0)
    setDismissed(false)
  }

  const pick = (u: User) => {
    if (!q) return
    const r = insertMention(text, q.start, caret, u)
    setPicked((p) => (p.some((x) => x.id === u.id) ? p : [...p, u]))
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
    const mentions = mentionIdsIn(body, [...teamPeople, ...otherPeople], picked)
    post.mutate([issueId, body, mentions, reply ? { parentId } : { shareWithClient: clientVisible && share }], {
      onSuccess: () => {
        setText('')
        setCaret(0)
        setShare(false)
        setPicked([])
        onDone?.()
      },
    })
  }

  return (
    <form
      className={cn('relative border bg-background focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30', reply ? 'rounded-xl p-1.5' : 'rounded-2xl p-2')}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="relative">
        {/* The box text is drawn here so tagged names show in color; the textarea above keeps the caret and selection */}
        <div
          aria-hidden
          data-testid="mention-mirror"
          className={cn('pointer-events-none absolute inset-0 overflow-hidden text-base break-words whitespace-pre-wrap md:text-sm', reply ? 'p-1.5' : 'p-2')}
        >
          {splitMentions(text, highlight).map((part, i) =>
            part.mention ? (
              <span key={i} className="rounded-sm bg-div-blue/15 text-link">
                {part.text}
              </span>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
          {'\u200b'}
        </div>
        <Textarea
          ref={ref}
          aria-label={reply ? 'Write a reply' : 'Write an update'}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          value={text}
          placeholder={reply ? 'Reply. Type @ to mention anyone.' : 'Write an update. Type @ to mention anyone.'}
          className={cn(
            'relative resize-none border-0 bg-transparent text-transparent caret-foreground shadow-none selection:bg-div-blue/30 selection:text-transparent focus-visible:ring-0 dark:bg-transparent',
            reply ? 'min-h-14 p-1.5' : 'min-h-20 p-2',
          )}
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
                pick(matches[active].person)
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                setDismissed(true)
                return
              }
            }
            if (e.key === 'Escape' && reply && !text.trim()) {
              e.preventDefault()
              onDone?.()
              return
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              submit()
            }
          }}
        />
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Mention someone"
          className="absolute bottom-full left-2 z-20 mb-1 max-h-72 w-72 max-w-[calc(100%-1rem)] overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
        >
          {matches.map(({ person: u, onTeam }, i) => (
            <Fragment key={u.id}>
              {(i === 0 || matches[i - 1].onTeam !== onTeam) && (
                <li role="presentation" className="px-2 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {onTeam ? 'Project team' : 'Everyone at Diversified'}
                </li>
              )}
              <li
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(u)
                }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm', i === active && 'bg-accent text-accent-foreground')}
              >
                <PersonAvatar person={u} className="size-7 shrink-0 text-[10px]" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{u.name}</span>
                  {u.title && <span className="truncate text-xs text-muted-foreground">{u.title}</span>}
                </span>
              </li>
            </Fragment>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2 px-2 pt-1">
        {reply ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onDone?.()}>
            Cancel
          </Button>
        ) : clientVisible ? (
          <label className="flex items-center gap-2 text-xs font-medium">
            <Switch checked={share} onCheckedChange={setShare} aria-label="Share with client" />
            Share with client
          </label>
        ) : (
          <span className="hidden text-xs text-muted-foreground sm:inline">Ctrl Enter to post. Mentioned people get a notice.</span>
        )}
        <Button type="submit" variant="solid" size="sm" disabled={!text.trim() || post.isPending} className="ml-auto">
          <Send /> {reply ? 'Reply' : 'Post update'}
        </Button>
      </div>
    </form>
  )
}

/** Top level updates in order, each with its replies oldest first. Replies whose update is gone show on their own. */
export function threadUpdates(comments: IssueComment[]): { update: IssueComment; replies: IssueComment[] }[] {
  const tops = comments.filter((c) => !c.parentId || !comments.some((p) => p.id === c.parentId))
  return tops.map((update) => ({
    update,
    replies: comments.filter((c) => c.parentId === update.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }))
}

function UpdateBubble({ comment, users, contacts, reply = false }: { comment: IssueComment; users: User[]; contacts: Contact[]; reply?: boolean }) {
  const author = users.find((u) => u.id === comment.authorId) ?? contacts.find((x) => x.id === comment.authorId)
  const completed = comment.body.startsWith('Closed as complete:')
  return (
    <div className="flex gap-3">
      <PersonAvatar person={author} className={reply ? 'size-7 text-[10px]' : undefined} />
      <div className={cn('min-w-0 flex-1 rounded-2xl rounded-tl-sm px-4 py-3', reply ? 'bg-muted/40 px-3 py-2' : 'bg-muted/60', completed && 'border-l-4 border-div-capri bg-div-capri/10')}>
        <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold">{author?.name ?? 'Unknown'}</span>
          <TimeAgo at={comment.createdAt} />
          {comment.clientVisible && <span className="rounded-md bg-div-plum/15 px-2 py-0.5 text-[11px] font-semibold text-div-plum">Shared with client</span>}
        </div>
        <CommentBody comment={comment} users={users} />
      </div>
    </div>
  )
}

export function IssueUpdates({
  issueId,
  comments,
  team,
  users,
  contacts,
  clientVisible = false,
}: {
  issueId: string
  comments: IssueComment[]
  team: User[]
  users: User[]
  contacts: Contact[]
  clientVisible?: boolean
}) {
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const { others } = issuePeopleChoices(team, users)
  const threads = threadUpdates(comments)
  return (
    <div className="grid gap-4">
      {threads.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No updates yet. Post the first one below.</p>
      ) : (
        <ol className="grid gap-4">
          {threads.map(({ update, replies }) => (
            <li key={update.id} className="grid gap-1.5">
              <UpdateBubble comment={update} users={users} contacts={contacts} />
              {(replies.length > 0 || replyTo === update.id) && (
                <ol aria-label="Replies" className="ml-[1.375rem] grid gap-2 border-l pt-1 pl-4 sm:ml-[1.125rem] sm:pl-6">
                  {replies.map((r) => (
                    <li key={r.id}>
                      <UpdateBubble comment={r} users={users} contacts={contacts} reply />
                    </li>
                  ))}
                  {replyTo === update.id && (
                    <li>
                      <Composer issueId={issueId} team={team} others={others} parentId={update.id} autoFocus onDone={() => setReplyTo(null)} />
                    </li>
                  )}
                </ol>
              )}
              {replyTo !== update.id && (
                <div className="ml-12 flex">
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setReplyTo(update.id)}>
                    <Reply /> Reply
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <Composer issueId={issueId} team={team} others={others} clientVisible={clientVisible} />
    </div>
  )
}
