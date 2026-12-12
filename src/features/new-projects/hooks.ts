import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  assignHandoffRole,
  countNewConversions,
  getHandoffCandidates,
  listConversions,
  markConversionsSeen,
  setHandoffCheck,
  startEngineering,
  syncConversionsFromD365,
  type ConversionFilter,
} from '@/data/api'
import type { HandoffRole, Id, ISODate } from '@/data/types'

export const NEW_COUNT_KEY = ['conversions', 'newCount'] as const

export const useConversions = (filter: ConversionFilter) => useQuery({ queryKey: ['conversions', 'list', filter], queryFn: () => listConversions(filter) })

export const useNewConversionCount = () => useQuery({ queryKey: NEW_COUNT_KEY, queryFn: countNewConversions })

export const useHandoffCandidates = (projectId: Id, role: HandoffRole, enabled: boolean) =>
  useQuery({ queryKey: ['conversions', 'candidates', projectId, role], queryFn: () => getHandoffCandidates(projectId, role), enabled })

const errorToast = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Something went wrong')

export function useMarkSeen() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => markConversionsSeen(),
    onSuccess: () => client.invalidateQueries({ queryKey: NEW_COUNT_KEY }),
  })
}

export function useHandoffEdits() {
  const sync = useMutation({
    mutationFn: syncConversionsFromD365,
    onSuccess: (r) =>
      r.added.length
        ? toast.success(`${r.added.length} new ${r.added.length === 1 ? 'project' : 'projects'} synced from D365`, {
            description: `${r.added.map((p) => p.code).join(', ')}. Directors and PMs have been told.`,
          })
        : toast.success('D365 is up to date', { description: 'No new conversions since the last sync.' }),
    onError: errorToast,
  })
  const assign = useMutation({
    mutationFn: (v: { projectId: Id; role: HandoffRole; userId: Id; name: string }) => assignHandoffRole(v.projectId, v.role, v.userId),
    onSuccess: (_r, v) => toast.success(`${v.name} added to the team`, { description: 'They have been told.' }),
    onError: errorToast,
  })
  const check = useMutation({
    mutationFn: (v: { conversionId: Id; step: 'kickoff' | 'bom' | 'toldVsSold'; done: boolean; kickoffDate?: ISODate }) =>
      setHandoffCheck(v.conversionId, v.step, v.done, { kickoffDate: v.kickoffDate }),
    onError: errorToast,
  })
  const start = useMutation({
    mutationFn: (v: { projectId: Id; code: string }) => startEngineering(v.projectId),
    onSuccess: (_r, v) => toast.success(`${v.code} moved to engineering`, { description: 'The team has been told.' }),
    onError: errorToast,
  })
  return { sync, assign, check, start }
}
