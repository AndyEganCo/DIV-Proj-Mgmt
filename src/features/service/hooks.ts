import { useMutation, useQuery } from '@tanstack/react-query'
import {
  acceptServiceHandoff,
  createServiceTicket,
  getServiceView,
  setHandoffItem,
  setServiceLead,
  setTicketStatus,
  syncHypercareFromD365,
  type TicketInput,
} from '@/data/api'
import type { ServiceTicketStatus } from '@/data/types'

export const useServiceView = (projectId: string) =>
  useQuery({ queryKey: ['service', projectId], queryFn: () => getServiceView(projectId), enabled: !!projectId })
export const useSyncHypercare = () => useMutation({ mutationFn: (projectId: string) => syncHypercareFromD365(projectId) })
export const useSetHandoffItem = () =>
  useMutation({ mutationFn: ({ projectId, key, done }: { projectId: string; key: string; done: boolean }) => setHandoffItem(projectId, key, done) })
export const useSetServiceLead = () =>
  useMutation({ mutationFn: ({ projectId, userId }: { projectId: string; userId: string }) => setServiceLead(projectId, userId) })
export const useAcceptHandoff = () => useMutation({ mutationFn: (projectId: string) => acceptServiceHandoff(projectId) })
export const useCreateTicket = () =>
  useMutation({ mutationFn: ({ projectId, input }: { projectId: string; input: TicketInput }) => createServiceTicket(projectId, input) })
export const useSetTicketStatus = () =>
  useMutation({ mutationFn: ({ id, status }: { id: string; status: ServiceTicketStatus }) => setTicketStatus(id, status) })
