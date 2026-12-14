import { useQuery } from '@tanstack/react-query'
import { getScheduleSetup } from '@/data/api'

export const useScheduleSetup = () => useQuery({ queryKey: ['schedule', 'setup'], queryFn: getScheduleSetup })
