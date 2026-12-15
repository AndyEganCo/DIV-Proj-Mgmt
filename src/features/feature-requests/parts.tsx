import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { BODY_MAX, featureStatusLabel, nextVote, TITLE_MAX, TITLE_MIN, type FeatureRequestView } from '@/data/api'
import type { FeatureRequestStatus } from '@/data/types'
import { cn } from '@/lib/utils'
import { useFeatureRequests, useVote } from './hooks'

const STATUS_STYLE: Record<FeatureRequestStatus, string> = {
  open: 'bg-muted text-muted-foreground',
  planned: 'border border-div-blue/40 text-div-blue-deep dark:text-div-blue',
  in_progress: 'bg-div-blue/15 text-div-blue-deep dark:text-div-blue',
  done: 'bg-div-capri/15 text-[#00776f] dark:text-div-capri',
  declined: 'bg-muted text-muted-foreground',
}

export function FeatureStatusBadge({ status, className }: { status: FeatureRequestStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_STYLE[status], className)}>
      {featureStatusLabel(status)}
    </span>
  )
}

/** Up arrow, score, down arrow. Clicking your current vote again takes it back. */
export function VoteControl({ request, className }: { request: FeatureRequestView; className?: string }) {
  const vote = useVote()
  const cast = (clicked: 1 | -1) => vote.mutate({ id: request.id, value: nextVote(request.myVote, clicked) })
  const arrow = 'size-8 rounded-md text-muted-foreground hover:bg-div-blue/10 hover:text-div-blue-deep dark:hover:text-div-blue'
  const on = 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue'
  return (
    <div className={cn('flex w-10 shrink-0 flex-col items-center', className)}>
      <Button
        variant="ghost"
        size="icon"
        className={cn(arrow, request.myVote === 1 && on)}
        aria-label={request.myVote === 1 ? 'Remove upvote' : 'Upvote'}
        aria-pressed={request.myVote === 1}
        onClick={() => cast(1)}
      >
        <ChevronUp className="size-5" />
      </Button>
      <span
        className={cn('font-display text-sm font-bold tabular-nums', request.myVote !== 0 && 'text-div-blue-deep dark:text-div-blue')}
        aria-label={`Score ${request.score}, ${request.ups} up, ${request.downs} down`}
        title={`${request.ups} up, ${request.downs} down`}
      >
        {request.score}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className={cn(arrow, request.myVote === -1 && on)}
        aria-label={request.myVote === -1 ? 'Remove downvote' : 'Downvote'}
        aria-pressed={request.myVote === -1}
        onClick={() => cast(-1)}
      >
        <ChevronDown className="size-5" />
      </Button>
    </div>
  )
}

/** Words of 3 letters or more, for spotting a request that already exists. */
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))

export function similarRequests(title: string, list: FeatureRequestView[], exceptId?: string) {
  const mine = words(title)
  if (mine.size === 0) return []
  return list
    .filter((r) => r.id !== exceptId)
    .map((r) => {
      const theirs = words(r.title)
      let shared = 0
      mine.forEach((w) => theirs.has(w) && shared++)
      return { r, shared }
    })
    .filter((x) => x.shared >= Math.min(2, mine.size))
    .sort((a, b) => b.shared - a.shared || b.r.score - a.r.score)
    .slice(0, 3)
    .map((x) => x.r)
}

/** New request, or editing one. Shows similar requests while you type so people vote instead. */
export function RequestDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
  pending,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial?: { id: string; title: string; body: string }
  onSubmit: (v: { title: string; body: string }) => Promise<unknown>
  pending: boolean
}) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const { data: all = [] } = useFeatureRequests()
  useEffect(() => {
    if (open) {
      setTitle(initial?.title ?? '')
      setBody(initial?.body ?? '')
    }
  }, [open, initial?.title, initial?.body])
  const similar = initial ? [] : similarRequests(title, all)
  const valid = title.trim().length >= TITLE_MIN

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? 'Edit request' : 'New feature request'}</DialogTitle>
          <DialogDescription>{initial ? 'Change the title or details.' : 'What would make Project Hub better for your work? Staff vote, and the top ideas get built first.'}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!valid) return
            try {
              await onSubmit({ title, body })
              onOpenChange(false)
            } catch {
              // the hook already showed the error; keep what they typed
            }
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="fr-title">Title</Label>
            <Input id="fr-title" value={title} maxLength={TITLE_MAX} placeholder="Export the team schedule to Excel" onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>
          {similar.length > 0 && (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="mb-1 text-xs font-medium text-muted-foreground">Already asked? Vote on it instead</div>
              <ul className="grid gap-1">
                {similar.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <span className="w-6 text-right text-xs font-semibold text-muted-foreground tabular-nums">{r.score}</span>
                    <Link to={`/feature-requests/${r.id}`} className="min-w-0 truncate text-div-blue-deep hover:underline dark:text-div-blue" onClick={() => onOpenChange(false)}>
                      {r.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="fr-body">Details (optional)</Label>
            <Textarea
              id="fr-body"
              value={body}
              maxLength={BODY_MAX}
              rows={5}
              placeholder="Who needs it, when, and what it saves. A project example helps."
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {initial ? 'Save' : 'Post request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
