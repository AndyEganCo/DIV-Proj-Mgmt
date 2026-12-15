import { useMutation, useQuery } from '@tanstack/react-query'
import {
  addAttachment,
  canEditProject,
  issueRights,
  createIssue,
  listAttachments,
  listLocations,
  listLookup,
  listProjectMembers,
  listProjects,
  removeAttachment,
  type NewAttachment,
  type NewIssue,
} from '@/data/api'
import type { Id, LookupListName } from '@/data/types'

export const useFormProjects = () =>
  useQuery({
    queryKey: ['issue-form', 'projects'],
    queryFn: async () => {
      // Only projects you can log issues on: your teams first, then the rest you can change (leads, admins)
      const [all, mine] = await Promise.all([listProjects({ editable: true }), listProjects({ mine: true })])
      const mineIds = new Set(mine.map((p) => p.id))
      return { mine: all.filter((p) => mineIds.has(p.id)), other: all.filter((p) => !mineIds.has(p.id)) }
    },
  })

/** Can the signed in person change this project's issues? Staff off the team only see them. */
export const useCanEditProject = (projectId: Id | undefined) =>
  useQuery({ queryKey: ['can-edit-project', projectId], queryFn: () => canEditProject(projectId!), enabled: !!projectId })

/** What the signed in person may change on one issue. An assignee off the team works that issue only. */
export const useIssueRights = (issueId: Id | undefined) =>
  useQuery({ queryKey: ['issue-rights', issueId], queryFn: () => issueRights(issueId!), enabled: !!issueId })

export const useProjectMembers = (projectId: Id) =>
  useQuery({ queryKey: ['project-members', projectId], queryFn: () => listProjectMembers(projectId), enabled: !!projectId })

export const useLocations = (projectId: Id) => useQuery({ queryKey: ['locations', projectId], queryFn: () => listLocations(projectId), enabled: !!projectId })

export const useLookup = (list: LookupListName, projectId: Id) =>
  useQuery({ queryKey: ['lookup', list, projectId], queryFn: () => listLookup(list, projectId || undefined) })

export const useAttachments = (issueId: Id) => useQuery({ queryKey: ['attachments', issueId], queryFn: () => listAttachments(issueId) })

/** Create the issue, then attach each photo. Returns the issue and any photos that failed. */
export const useCreateIssueWithPhotos = () =>
  useMutation({
    mutationFn: async ({ issue, photos }: { issue: NewIssue; photos: NewAttachment[] }) => {
      const created = await createIssue(issue)
      const failed: string[] = []
      for (const p of photos) {
        try {
          await addAttachment(created.id, p)
        } catch {
          failed.push(p.name)
        }
      }
      return { issue: created, failed }
    },
  })

export const useAddAttachment = () => useMutation({ mutationFn: ({ issueId, photo }: { issueId: Id; photo: NewAttachment }) => addAttachment(issueId, photo) })

export const useRemoveAttachment = () => useMutation({ mutationFn: (id: Id) => removeAttachment(id) })
