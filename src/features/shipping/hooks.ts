import { useMutation, useQuery } from '@tanstack/react-query'
import {
  fetchCarrierTracking,
  getReceivingSheet,
  getSampleEmails,
  ingestForwardedEmail,
  logReceivingIssue,
  receiveShipment,
  refreshTracking,
  type ReceiveInput,
  type ReceivingProblem,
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

export const useSampleEmails = () => useQuery({ queryKey: ['sampleEmails'], queryFn: getSampleEmails })

export const useIngestEmail = () => useMutation({ mutationFn: (raw: string) => ingestForwardedEmail(raw) })

export const useRefreshTracking = () =>
  useMutation({ mutationFn: ({ shipmentId, delayDays }: { shipmentId: string; delayDays?: number }) => refreshTracking(shipmentId, { delayDays }) })

export const useReceivingSheet = (shipmentId: string, enabled: boolean) =>
  useQuery({ queryKey: ['receiving', shipmentId], queryFn: () => getReceivingSheet(shipmentId), enabled })

export const useReceiveShipment = () =>
  useMutation({ mutationFn: ({ shipmentId, input }: { shipmentId: string; input: ReceiveInput }) => receiveShipment(shipmentId, input) })

export const useLogReceivingIssue = () =>
  useMutation({
    mutationFn: ({ shipmentId, receiptId, problem }: { shipmentId: string; receiptId: string; problem: Pick<ReceivingProblem, 'lineId' | 'kind'> }) =>
      logReceivingIssue(shipmentId, receiptId, problem),
  })
