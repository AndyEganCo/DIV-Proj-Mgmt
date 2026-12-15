import { useMutation } from '@tanstack/react-query'
import {
  addTracking,
  deletePurchaseOrder,
  deleteShipment,
  savePurchaseOrder,
  setReceivedQty,
  updateShipment,
  type PurchaseOrderInput,
  type TrackingInput,
} from '@/data/api'
export { usePurchaseOrders } from '@/features/shipping/hooks'

export const useSavePurchaseOrder = () =>
  useMutation({ mutationFn: ({ projectId, input, id }: { projectId: string; input: PurchaseOrderInput; id?: string }) => savePurchaseOrder(projectId, input, id) })

export const useDeletePurchaseOrder = () => useMutation({ mutationFn: (id: string) => deletePurchaseOrder(id) })

export const useAddTracking = () => useMutation({ mutationFn: ({ poId, input }: { poId: string; input: TrackingInput }) => addTracking(poId, input) })

export const useUpdateShipment = () => useMutation({ mutationFn: ({ id, input }: { id: string; input: TrackingInput }) => updateShipment(id, input) })

export const useDeleteShipment = () => useMutation({ mutationFn: (id: string) => deleteShipment(id) })

export const useSetReceivedQty = () => useMutation({ mutationFn: ({ lineId, qty }: { lineId: string; qty: number }) => setReceivedQty(lineId, qty) })
