import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCanEditProject } from './hooks'
import { NewIssueDialog } from './NewIssueDialog'
import { useProjectIdInPath } from '@/features/projects/ProjectRefRoute'

/**
 * The gradient New issue button. Inside a project it preselects that project, and it is hidden
 * on projects the person can only see (staff off the team).
 * <NewIssueButton /> or <NewIssueButton projectId={id} compact />
 */
export function NewIssueButton({ projectId, compact = false, className }: { projectId?: string; compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const inPath = useProjectIdInPath()
  const inProject = projectId ?? inPath
  const { data: canEdit = true } = useCanEditProject(inProject)
  if (inProject && !canEdit) return null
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
