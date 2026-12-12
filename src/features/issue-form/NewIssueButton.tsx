import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useMatch } from 'react-router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { NewIssueDialog } from './NewIssueDialog'

/**
 * The gradient New issue button. Inside a project it preselects that project.
 * <NewIssueButton /> or <NewIssueButton projectId={id} compact />
 */
export function NewIssueButton({ projectId, compact = false, className }: { projectId?: string; compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const match = useMatch('/projects/:projectId/*')
  const inProject = projectId ?? match?.params.projectId
  return (
    <>
      <Button onClick={() => setOpen(true)} className={className}>
        <Plus />
        <span className={cn(compact && 'max-sm:sr-only')}>New issue</span>
      </Button>
      <NewIssueDialog open={open} onOpenChange={setOpen} projectId={inProject} />
    </>
  )
}
