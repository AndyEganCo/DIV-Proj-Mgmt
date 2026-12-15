import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  addFeatureComment,
  applyVote,
  createFeatureRequest,
  deleteFeatureComment,
  deleteFeatureRequest,
  listFeatureComments,
  listFeatureRequests,
  setFeatureRequestStatus,
  updateFeatureRequest,
  voteFeatureRequest,
  type FeatureRequestView,
  type FeatureVoteValue,
} from '@/data/api'
import type { FeatureRequestStatus } from '@/data/types'

const KEY = ['featureRequests'] as const

export const useFeatureRequests = () => useQuery({ queryKey: KEY, queryFn: listFeatureRequests })

export const useFeatureComments = (requestId: string) =>
  useQuery({ queryKey: [...KEY, 'comments', requestId], queryFn: () => listFeatureComments(requestId) })

/** The beta writes straight to Supabase (no store write), so refresh the board after every change. */
function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: KEY })
}

const showError = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Something went wrong')

/** Votes show at once, then settle on what the server counted. */
export function useVote() {
  const qc = useQueryClient()
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, value }: { id: string; value: FeatureVoteValue }) => voteFeatureRequest(id, value),
    onMutate: async ({ id, value }) => {
      await qc.cancelQueries({ queryKey: KEY, exact: true })
      const before = qc.getQueryData<FeatureRequestView[]>(KEY)
      qc.setQueryData<FeatureRequestView[]>(KEY, (list) => list?.map((r) => (r.id === id ? applyVote(r, value) : r)))
      return { before }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(KEY, ctx.before)
      showError(e)
    },
    onSettled: refresh,
  })
}

export function useCreateFeatureRequest() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: createFeatureRequest, onSuccess: refresh, onError: showError })
}

export function useUpdateFeatureRequest() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, title, body }: { id: string; title: string; body: string }) => updateFeatureRequest(id, { title, body }),
    onSuccess: refresh,
    onError: showError,
  })
}

export function useSetFeatureStatus() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: FeatureRequestStatus; note: string }) => setFeatureRequestStatus(id, status, note),
    onSuccess: refresh,
    onError: showError,
  })
}

export function useDeleteFeatureRequest() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: deleteFeatureRequest, onSuccess: refresh, onError: showError })
}

export function useAddFeatureComment() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ requestId, body }: { requestId: string; body: string }) => addFeatureComment(requestId, body),
    onSuccess: refresh,
    onError: showError,
  })
}

export function useDeleteFeatureComment() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: deleteFeatureComment, onSuccess: refresh, onError: showError })
}
