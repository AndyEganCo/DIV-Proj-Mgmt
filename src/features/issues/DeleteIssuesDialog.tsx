import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { restoreIssues } from '@/data/api'
import { useDeleteIssues } from './hooks'

export interface IssueToDelete {
  id: string
  /** Number to show, for example #42 or HOWATLAN-0020648 #42 */
  label: string
  title: string
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

/**
 * Asks before deleting one or more issues. Deleted issues can be restored (the toast offers
 * Undo, and admins have Admin > Deleted issues), so this is a plain confirm, not a typed one.
 */
export function DeleteIssuesDialog({
  issues,
  open,
  onOpenChange,
  onDeleted,
}: {
  issues: IssueToDelete[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}) {
  const remove = useDeleteIssues()
  const one = issues.length === 1
  const ids = issues.map((i) => i.id)
  const run = () =>
    remove.mutate(ids, {
      onSuccess: (n) => {
        onOpenChange(false)
        onDeleted?.()
        toast.success(one ? `${issues[0].label} deleted` : `${n} issues deleted`, {
          action: {
            label: 'Undo',
            onClick: () =>
              void restoreIssues(ids).then(
                () => toast.success(one ? `${issues[0].label} restored` : `${ids.length} issues restored`),
                (e) => toast.error(message(e)),
              ),
          },
        })
      },
      onError: (e) => toast.error(message(e)),
    })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display">{one ? `Delete ${issues[0]?.label ?? 'issue'}?` : `Delete ${issues.length} issues?`}</DialogTitle>
          <DialogDescription>
            {one ? 'It' : 'They'} will leave every list, with {one ? 'its' : 'their'} updates and photos. The person who logged {one ? 'it' : 'an issue'}, a project PM or an
            admin can restore {one ? 'it' : 'them'}. The history is kept.
          </DialogDescription>
        </DialogHeader>
        {issues.length > 0 && (
          <ul aria-label="Issues to delete" className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {issues.map((i) => (
              <li key={i.id} className="flex gap-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{i.label}</span>
                <span className="min-w-0 truncate">{i.title}</span>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Keep
          </Button>
          <Button type="button" variant="destructive" onClick={run} disabled={remove.isPending || issues.length === 0}>
            {remove.isPending ? 'Deleting' : one ? 'Delete issue' : `Delete ${issues.length} issues`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
