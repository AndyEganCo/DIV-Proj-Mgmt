import { useMutation, useQuery } from '@tanstack/react-query'
import { createRisk, getRiskHistory, getRiskRegister, listProjectMembers, updateRisk, type RiskInput } from '@/data/api'

export const useRiskRegister = (projectId: string) =>
  useQuery({ queryKey: ['risk-register', projectId], queryFn: () => getRiskRegister(projectId), enabled: !!projectId })

export const useRiskHistory = (riskId: string | null) =>
  useQuery({ queryKey: ['risk-history', riskId], queryFn: () => getRiskHistory(riskId!), enabled: !!riskId })

export const useProjectTeam = (projectId: string) =>
  useQuery({ queryKey: ['project-members', projectId], queryFn: () => listProjectMembers(projectId), enabled: !!projectId })

export const useCreateRisk = () => useMutation({ mutationFn: ({ projectId, input }: { projectId: string; input: RiskInput }) => createRisk(projectId, input) })

export const useUpdateRisk = () => useMutation({ mutationFn: ({ id, patch }: { id: string; patch: Partial<RiskInput> }) => updateRisk(id, patch) })
