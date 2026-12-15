import { useMutation, useQuery } from '@tanstack/react-query'
import {
  addTracking,
  applyIrImport,
  previewIrImport,
  type IrRow,
  deletePurchaseOrder,
  deleteShipment,
  listProjectShipmentsWithoutPo,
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

export const useAddTracking = () =>
  useMutation({ mutationFn: ({ poId, input, projectId }: { poId: string | null; input: TrackingInput; projectId?: string }) => addTracking(poId, input, projectId) })

export const useUpdateShipment = () =>
  useMutation({ mutationFn: ({ id, input, linkPoId }: { id: string; input: TrackingInput; linkPoId?: string | null }) => updateShipment(id, input, linkPoId) })

/** Tracking on the project with no PO */
export const useShipmentsWithoutPo = (projectId: string) =>
  useQuery({ queryKey: ['shipmentsWithoutPo', projectId], queryFn: () => listProjectShipmentsWithoutPo(projectId), enabled: !!projectId })

export const useDeleteShipment = () => useMutation({ mutationFn: (id: string) => deleteShipment(id) })

export const useSetReceivedQty = () => useMutation({ mutationFn: ({ lineId, qty }: { lineId: string; qty: number }) => setReceivedQty(lineId, qty) })

export const usePreviewIrImport = () => useMutation({ mutationFn: ({ projectId, file }: { projectId: string; file: File }) => previewIrImport(projectId, file) })

export const useApplyIrImport = () => useMutation({ mutationFn: ({ projectId, rows }: { projectId: string; rows: IrRow[] }) => applyIrImport(projectId, rows) })
