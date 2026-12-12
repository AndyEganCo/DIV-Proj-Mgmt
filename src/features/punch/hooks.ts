import { useMutation, useQuery } from '@tanstack/react-query'
import {
  addAttachment,
  bulkUpdatePunch,
  createPunchItem,
  finishPunchWalk,
  getPunchReport,
  listLocations,
  listLookup,
  listProjectMembers,
  listPunchItems,
  type NewAttachment,
  type NewPunchItem,
  type PunchBulkPatch,
} from '@/data/api'
import type { Id } from '@/data/types'

export const usePunchItems = (projectId: Id) => useQuery({ queryKey: ['punch', projectId], queryFn: () => listPunchItems(projectId), enabled: !!projectId })

export const usePunchReport = (projectId: Id, opts: { clientCopy: boolean; includeClosed: boolean }) =>
  useQuery({ queryKey: ['punch-report', projectId, opts], queryFn: () => getPunchReport(projectId, opts), enabled: !!projectId })

export const usePunchRooms = (projectId: Id) => useQuery({ queryKey: ['locations', projectId], queryFn: () => listLocations(projectId), enabled: !!projectId })

export const usePunchTeam = (projectId: Id) =>
  useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => listProjectMembers(projectId),
    enabled: !!projectId,
    select: (members) => members.filter((m) => m.role !== 'client' && m.role !== 'viewer').sort((a, b) => a.user.name.localeCompare(b.user.name)),
  })

export const usePunchSystems = (projectId: Id) => useQuery({ queryKey: ['lookup', 'system', projectId], queryFn: () => listLookup('system', projectId) })

/** Save one walk item, then its photo. A failed photo does not lose the item. */
export const useLogPunchItem = () =>
  useMutation({
    mutationFn: async ({ item, photo }: { item: NewPunchItem; photo: NewAttachment | null }) => {
      const issue = await createPunchItem(item)
      let photoSaved = !photo
      if (photo) {
        try {
          await addAttachment(issue.id, photo)
          photoSaved = true
        } catch {
          photoSaved = false
        }
      }
      return { issue, photoSaved }
    },
  })

export const useFinishPunchWalk = () => useMutation({ mutationFn: ({ projectId, ids }: { projectId: Id; ids: Id[] }) => finishPunchWalk(projectId, ids) })

export const useBulkUpdatePunch = () => useMutation({ mutationFn: ({ ids, patch }: { ids: Id[]; patch: PunchBulkPatch }) => bulkUpdatePunch(ids, patch) })
