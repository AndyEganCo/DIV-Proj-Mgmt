import { NavLink } from 'react-router'
import { cn } from '@/lib/utils'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/** Agenda and minutes live side by side under the project's Meeting tab */
export function MeetingViewSwitch() {
  const projectId = useProjectId() ?? ''
  const item = ({ isActive }: { isActive: boolean }) =>
    cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground', isActive && 'bg-secondary text-foreground')
  return (
    <nav aria-label="Meeting views" className="inline-flex w-fit rounded-lg border p-0.5">
      <NavLink to={`/projects/${projectRefOf(projectId)}/meeting`} end className={item}>
        Agenda
      </NavLink>
      <NavLink to={`/projects/${projectRefOf(projectId)}/meeting/minutes`} className={item}>
        Minutes
      </NavLink>
    </nav>
  )
}
