import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { searchEverything } from '@/data/api'

/** Global search results. Keeps the last results on screen while the next query runs. */
export const useGlobalSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q.trim().toLowerCase()],
    queryFn: () => searchEverything(q),
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
  })
