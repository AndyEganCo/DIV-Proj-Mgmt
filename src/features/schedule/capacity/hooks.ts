import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  approveAssignmentRequest,
  approveMoveRequest,
  declineMoveRequest,
  listMoveRequests,
  requestBookingMove,
  type MoveRequestInput,
  countPendingRequests,
  createAssignmentRequest,
  declineAssignmentRequest,
  findFreePeople,
  getCapacityHeatMap,
  getRequestCandidates,
  listAssignmentRequests,
  listProjects,
  queueSprintSummaries,
  type FreeQuery,
  type RequestChanges,
} from '@/data/api'
import type { Id, ISODate, Region, WorkType } from '@/data/types'

export const useHeatMap = (opts: { region?: Region; workType?: WorkType; count?: number }) =>
  useQuery({ queryKey: ['schedule', 'heatmap', opts], queryFn: () => getCapacityHeatMap(opts), placeholderData: keepPreviousData })

export const useFreePeople = (q: FreeQuery) =>
  useQuery({ queryKey: ['schedule', 'free', q], queryFn: () => findFreePeople(q), placeholderData: keepPreviousData })

export const useRequests = () => useQuery({ queryKey: ['schedule', 'requests'], queryFn: () => listAssignmentRequests() })

export const usePendingCount = () => useQuery({ queryKey: ['schedule', 'requests', 'pending'], queryFn: countPendingRequests })

export const useCandidates = (requestId: Id | null, edits: RequestChanges = {}) =>
  useQuery({
    queryKey: ['schedule', 'candidates', requestId, edits],
    queryFn: () => getRequestCandidates(requestId!, edits),
    enabled: !!requestId,
    placeholderData: (prev) => prev,
  })

export const useRequestProjects = () => useQuery({ queryKey: ['projects', { mine: false, internal: true }], queryFn: () => listProjects({ internal: true }) })

const onError = (e: Error) => toast.error(e.message)

export const useCreateRequest = () => useMutation({ mutationFn: createAssignmentRequest, onError })
export const useApproveRequest = () =>
  useMutation({
    mutationFn: ({ id, userId, note, edits }: { id: Id; userId: Id; note?: string; edits?: RequestChanges }) => approveAssignmentRequest(id, userId, note, edits),
    onError,
  })
export const useDeclineRequest = () => useMutation({ mutationFn: ({ id, reason }: { id: Id; reason: string }) => declineAssignmentRequest(id, reason), onError })
export const useMoveRequests = () => useQuery({ queryKey: ['schedule', 'moves'], queryFn: () => listMoveRequests() })
export const useRequestMove = () =>
  useMutation({ mutationFn: ({ id, input }: { id: Id; input: MoveRequestInput }) => requestBookingMove(id, input), onError })
export const useApproveMove = () =>
  useMutation({ mutationFn: ({ id, start, end, note }: { id: Id; start?: ISODate; end?: ISODate; note?: string }) => approveMoveRequest(id, { start, end, note }), onError })
export const useDeclineMove = () => useMutation({ mutationFn: ({ id, reason }: { id: Id; reason: string }) => declineMoveRequest(id, reason), onError })
export const useQueueSummaries = () => useMutation({ mutationFn: queueSprintSummaries, onError })
