import { z } from 'zod'
import { ISSUE_PRIORITIES } from '@/data/types'
import type { NewIssue } from '@/data/api'

export const issueFormSchema = z.object({
  projectId: z.string().min(1, 'Pick a project'),
  title: z.string().trim().min(1, 'Add a short title').max(140, 'Keep the title under 140 characters'),
  description: z.string().max(4000, 'Keep the description under 4000 characters'),
  locationId: z.string(),
  system: z.string(),
  activityArea: z.string(),
  priority: z.enum(ISSUE_PRIORITIES),
  dueDate: z.union([z.literal(''), z.iso.date('Use a valid date')]),
  assigneeId: z.string(),
  meetingAgenda: z.boolean(),
})

export type IssueFormValues = z.infer<typeof issueFormSchema>

export function emptyIssueForm(projectId = ''): IssueFormValues {
  return {
    projectId,
    title: '',
    description: '',
    locationId: '',
    system: '',
    activityArea: '',
    priority: 'Medium',
    dueDate: '',
    assigneeId: '',
    meetingAgenda: false,
  }
}

/** Form values to the api shape: blanks become null or are left to defaults. */
export function toNewIssue(v: IssueFormValues): NewIssue {
  return {
    projectId: v.projectId,
    title: v.title.trim(),
    description: v.description.trim(),
    locationId: v.locationId || null,
    system: v.system,
    activityArea: v.activityArea,
    priority: v.priority,
    dueDate: v.dueDate || null,
    assigneeId: v.assigneeId || null,
    meetingAgenda: v.meetingAgenda,
  }
}
