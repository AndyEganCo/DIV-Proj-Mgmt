import { useQuery } from '@tanstack/react-query'
import { getPortfolioStats, type PortfolioFilter } from '@/data/api'

export const usePortfolioStats = (filter: PortfolioFilter, enabled = true) =>
  useQuery({ queryKey: ['portfolio', filter], queryFn: () => getPortfolioStats(filter), enabled })
