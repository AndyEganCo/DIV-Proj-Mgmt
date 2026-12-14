import { RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import type { DeletedIssueRow } from '@/data/api'
import { useDeletedIssues, usePurgeIssue, useRestoreIssues } from '@/features/issues/hooks'
import { formatDateTime } from '@/lib/dates'

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

/** Deleted issues: restore one, or delete it for good with its photos. */
export function DeletedIssuesTab() {
  const { data, isLoading, error, refetch } = useDeletedIssues()
  const restore = useRestoreIssues()
  const purge = usePurgeIssue()
  const [purging, setPurging] = useState<DeletedIssueRow | null>(null)

  const onRestore = (d: DeletedIssueRow) =>
    restore.mutate([d.id], {
      onSuccess: () => {
        toast.success(`${d.label} restored`)
        void refetch()
      },
      onError: (e) => toast.error(message(e)),
    })
  const onPurge = (d: DeletedIssueRow) =>
    purge.mutate(d.id, {
      onSuccess: () => {
        toast.success(`${d.label} deleted for good`)
        setPurging(null)
        void refetch()
      },
      onError: (e) => toast.error(message(e)),
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Deleted issues</CardTitle>
        <CardDescription>
          Issues people deleted, newest first. Restore brings one back with its updates and photos. Delete for good also removes its photos. The history of every
          delete stays on the project.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-32 rounded-lg" />
        ) : error ? (
          <p className="text-sm text-muted-foreground">{message(error)}</p>
        ) : !data?.length ? (
          <p className="text-sm text-muted-foreground">No deleted issues.</p>
        ) : (
          <ul aria-label="Deleted issues" className="divide-y rounded-lg border">
            {data.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">{d.label}</span>
                    <span className="font-medium">{d.title}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Deleted by {d.deletedByName} on {formatDateTime(d.deletedAt)}
                    {d.photoCount > 0 && `, ${d.photoCount} ${d.photoCount === 1 ? 'photo' : 'photos'}`}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => onRestore(d)} disabled={restore.isPending}>
                    <RotateCcw aria-hidden /> Restore
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setPurging(d)}>
                    <Trash2 aria-hidden /> Delete for good
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog open={!!purging} onOpenChange={(o) => !o && setPurging(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display">Delete {purging?.label} for good?</DialogTitle>
            <DialogDescription>
              This removes the issue, its updates and {purging?.photoCount ? `its ${purging.photoCount} ${purging.photoCount === 1 ? 'photo' : 'photos'}` : 'any photos'}. It cannot be
              undone. The project history keeps a line saying it was deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPurging(null)}>
              Keep
            </Button>
            <Button type="button" variant="destructive" disabled={purge.isPending} onClick={() => purging && onPurge(purging)}>
              {purge.isPending ? 'Deleting' : 'Delete for good'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
