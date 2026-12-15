import { ArrowLeft, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { canEditFeatureRequest, COMMENT_MAX, FEATURE_STATUSES, getCurrentUser, isAdmin, listUsers, userName } from '@/data/api'
import type { FeatureRequestStatus } from '@/data/types'
import { timeAgo } from '@/features/notifications/events'
import { useQuery } from '@tanstack/react-query'
import {
  useAddFeatureComment,
  useDeleteFeatureComment,
  useDeleteFeatureRequest,
  useFeatureComments,
  useFeatureRequests,
  useSetFeatureStatus,
  useUpdateFeatureRequest,
} from './hooks'
import { FeatureStatusBadge, RequestDialog, VoteControl } from './parts'

/** Asks before something that cannot be undone. */
function ConfirmDelete({ what, onConfirm, onClose }: { what: { title: string; text: string } | null; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog open={!!what} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{what?.title}</DialogTitle>
          <DialogDescription>{what?.text}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StatusEditor({ id, status, note }: { id: string; status: FeatureRequestStatus; note: string | null }) {
  const save = useSetFeatureStatus()
  const [next, setNext] = useState(status)
  const [text, setText] = useState(note ?? '')
  useEffect(() => {
    setNext(status)
    setText(note ?? '')
  }, [status, note])
  const dirty = next !== status || text.trim() !== (note ?? '')
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <div className="text-xs font-semibold text-muted-foreground">Status (admins)</div>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect aria-label="Status" value={next} onChange={(e) => setNext(e.target.value as FeatureRequestStatus)} className="w-40">
          {FEATURE_STATUSES.map((s) => (
            <NativeSelectOption key={s.value} value={s.value}>
              {s.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button
          size="sm"
          variant="outline"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ id, status: next, note: text }, { onSuccess: () => toast.success('Status saved') })}
        >
          Save status
        </Button>
      </div>
      <Textarea aria-label="Status note" rows={2} maxLength={500} value={text} placeholder="Note for voters (optional), for example when it will ship or why not" onChange={(e) => setText(e.target.value)} />
      <p className="text-xs text-muted-foreground">Changing the status tells the author and everyone who upvoted it.</p>
    </div>
  )
}

export function FeatureRequestPage() {
  const { requestId = '' } = useParams()
  const navigate = useNavigate()
  const me = getCurrentUser()
  const { data: all = [], isLoading } = useFeatureRequests()
  const { data: comments = [] } = useFeatureComments(requestId)
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const update = useUpdateFeatureRequest()
  const remove = useDeleteFeatureRequest()
  const addComment = useAddFeatureComment()
  const removeComment = useDeleteFeatureComment()
  const [editing, setEditing] = useState(false)
  const [comment, setComment] = useState('')
  const [confirm, setConfirm] = useState<{ title: string; text: string; run: () => void } | null>(null)
  const request = all.find((r) => r.id === requestId)
  const userOf = (id: string | null) => users.find((u) => u.id === id)

  const back = (
    <Link to="/feature-requests" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> Feature requests
    </Link>
  )

  if (!request) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <p className="py-10 text-center text-sm text-muted-foreground">{isLoading ? 'Loading' : 'This request was deleted or never existed.'}</p>
      </div>
    )
  }

  const canEdit = canEditFeatureRequest(request)
  const admin = isAdmin()

  return (
    <div className="mx-auto max-w-3xl">
      {back}
      <Card className="gap-0 py-0">
        <div className="flex gap-2 p-3 sm:gap-3 sm:p-4">
          <VoteControl request={request} />
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex items-start gap-2">
              <h1 className="min-w-0 flex-1 font-display text-lg font-bold break-words text-div-navy md:text-xl dark:text-white">{request.title}</h1>
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Request actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setEditing(true)}>
                      <Pencil /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() =>
                        setConfirm({
                          title: 'Delete this request?',
                          text: 'Its votes and comments go with it. This cannot be undone.',
                          run: () =>
                            remove.mutate(request.id, {
                              onSuccess: () => {
                                toast.success('Request deleted')
                                navigate('/feature-requests')
                              },
                            }),
                        })
                      }
                    >
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <FeatureStatusBadge status={request.status} />
              <span>
                {request.authorId ? userName(request.authorId) : 'Former staff'}, {timeAgo(request.createdAt)}
              </span>
              <span className="tabular-nums">
                {request.ups} up, {request.downs} down
              </span>
            </div>
            {request.body && <p className="mt-3 text-sm whitespace-pre-wrap break-words">{request.body}</p>}
            {request.statusNote && (
              <div className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                <span className="font-medium">{request.statusBy ? userName(request.statusBy) : 'Admin'}:</span> {request.statusNote}
              </div>
            )}
            {admin && (
              <div className="mt-4">
                <StatusEditor id={request.id} status={request.status} note={request.statusNote} />
              </div>
            )}
          </div>
        </div>

        <div className="border-t p-3 sm:p-4">
          <h2 className="mb-3 font-display text-sm font-semibold">
            Comments <span className="font-sans font-normal text-muted-foreground tabular-nums">{comments.length}</span>
          </h2>
          <ul className="grid gap-3">
            {comments.map((c) => (
              <li key={c.id} className="flex gap-2.5">
                <UserAvatar user={userOf(c.authorId)} className="size-7 text-[10px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{c.authorId ? userName(c.authorId) : 'Former staff'}</span>
                    <span>{timeAgo(c.createdAt)}</span>
                    {(c.authorId === me?.id || admin) && (
                      <button
                        type="button"
                        className="ml-auto hover:text-foreground"
                        onClick={() => setConfirm({ title: 'Delete this comment?', text: 'This cannot be undone.', run: () => removeComment.mutate(c.id) })}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm whitespace-pre-wrap break-words">{c.body}</p>
                </div>
              </li>
            ))}
          </ul>
          <form
            className="mt-4 grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!comment.trim()) return
              addComment.mutate({ requestId: request.id, body: comment }, { onSuccess: () => setComment('') })
            }}
          >
            <Label htmlFor="fr-comment" className="sr-only">
              Add a comment
            </Label>
            <Textarea id="fr-comment" rows={2} maxLength={COMMENT_MAX} value={comment} placeholder="Add a comment" onChange={(e) => setComment(e.target.value)} />
            <div className="flex justify-end">
              <Button type="submit" size="sm" variant="outline" disabled={!comment.trim() || addComment.isPending}>
                Comment
              </Button>
            </div>
          </form>
        </div>
      </Card>

      <ConfirmDelete what={confirm} onConfirm={() => confirm?.run()} onClose={() => setConfirm(null)} />
      <RequestDialog
        open={editing}
        onOpenChange={setEditing}
        initial={request}
        pending={update.isPending}
        onSubmit={(v) => update.mutateAsync({ id: request.id, ...v })}
      />
    </div>
  )
}
