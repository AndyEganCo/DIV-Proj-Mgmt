import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dismissDarkModeSuggestion, getDarkModeSuggestion } from '@/data/api'

export function useDarkModeSuggestion(userId: string) {
  return useQuery({ queryKey: ['darkModeSuggestion', userId], queryFn: getDarkModeSuggestion })
}

export function useAnswerDarkModeSuggestion(userId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: dismissDarkModeSuggestion,
    onMutate: () => qc.setQueryData(['darkModeSuggestion', userId], { show: false }),
  })
}
