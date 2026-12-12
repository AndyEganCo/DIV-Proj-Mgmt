import { useMutation, useQuery } from '@tanstack/react-query'
import {
  fetchCarrierTracking,
  ignoreInboundEmail,
  listEmailReviewQueue,
  listPurchaseOrders,
  listRoomReceipts,
  listShipments,
  matchInboundEmail,
  type ShipmentFilter,
} from '@/data/api'

export const usePurchaseOrders = (projectId?: string) =>
  useQuery({ queryKey: ['purchaseOrders', projectId ?? 'all'], queryFn: () => listPurchaseOrders(projectId) })

export const useShipments = (filter: ShipmentFilter = {}) => useQuery({ queryKey: ['shipments', filter], queryFn: () => listShipments(filter) })

export const useRoomReceipts = (projectId: string) => useQuery({ queryKey: ['roomReceipts', projectId], queryFn: () => listRoomReceipts(projectId) })

export const useEmailReviewQueue = () => useQuery({ queryKey: ['inboundEmails', 'needs review'], queryFn: listEmailReviewQueue })

export const useCarrierTracking = (shipmentId: string, enabled: boolean) =>
  useQuery({ queryKey: ['tracking', shipmentId], queryFn: () => fetchCarrierTracking(shipmentId), enabled })

export const useMatchEmail = () => useMutation({ mutationFn: ({ emailId, poId }: { emailId: string; poId: string }) => matchInboundEmail(emailId, poId) })

export const useIgnoreEmail = () => useMutation({ mutationFn: (emailId: string) => ignoreInboundEmail(emailId) })
