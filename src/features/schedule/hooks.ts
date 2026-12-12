import { useQuery } from '@tanstack/react-query'
import { getScheduleBoard } from '@/data/api'

export const useScheduleBoard = () =>
  useQuery({
    queryKey: ['schedule', 'board'],
    queryFn: () => getScheduleBoard(),
  })
