import { useQuery } from '@tanstack/react-query'
import { getMyWork } from '@/data/api'

export const useMyWork = () => useQuery({ queryKey: ['myWork'], queryFn: getMyWork })
