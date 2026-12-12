import { useQuery } from '@tanstack/react-query'
import { listUsers } from '@/data/api'

export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: listUsers })
