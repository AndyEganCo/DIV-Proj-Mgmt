import { useQuery } from '@tanstack/react-query'
import { getScanView, listLabelTargets, type ScanKind } from '@/data/api'

export const useLabelTargets = (projectId: string) =>
  useQuery({ queryKey: ['label-targets', projectId], queryFn: () => listLabelTargets(projectId), enabled: !!projectId })

export const useScanView = (kind: ScanKind, id: string) =>
  useQuery({ queryKey: ['scan', kind, id], queryFn: () => getScanView(kind, id), enabled: !!id })
