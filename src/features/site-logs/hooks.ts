import { useMutation, useQuery } from '@tanstack/react-query'
import {
  addSiteLogPhotos,
  canWriteSiteLogs,
  deleteSiteLogDraft,
  getSiteLog,
  getSiteWeek,
  listMyTodaySiteLogs,
  listSiteLogs,
  signSiteLog,
  startSiteLog,
  updateSiteLog,
  type SiteLogPatch,
} from '@/data/api'
import type { SiteLogPhoto } from '@/data/types'

export const useSiteLogs = (projectId: string | undefined) =>
  useQuery({ queryKey: ['site-logs', projectId], queryFn: () => listSiteLogs(projectId!), enabled: !!projectId })

export const useCanWriteSiteLogs = (projectId: string | undefined) =>
  useQuery({ queryKey: ['site-logs-access', projectId], queryFn: () => canWriteSiteLogs(projectId!), enabled: !!projectId })

export const useSiteLog = (logId: string | undefined) =>
  useQuery({ queryKey: ['site-log', logId], queryFn: () => getSiteLog(logId!), enabled: !!logId })

export const useSiteWeek = (projectId: string | undefined, weekOf: string) =>
  useQuery({ queryKey: ['site-week', projectId, weekOf], queryFn: () => getSiteWeek(projectId!, weekOf), enabled: !!projectId })

export const useMyTodaySiteLogs = () => useQuery({ queryKey: ['site-logs-today'], queryFn: () => listMyTodaySiteLogs() })

export const useStartSiteLog = () => useMutation({ mutationFn: ({ projectId, date }: { projectId: string; date?: string }) => startSiteLog(projectId, date) })

export const useUpdateSiteLog = () => useMutation({ mutationFn: ({ id, patch }: { id: string; patch: SiteLogPatch }) => updateSiteLog(id, patch) })

export const useAddSiteLogPhotos = () =>
  useMutation({ mutationFn: ({ id, photos }: { id: string; photos: Omit<SiteLogPhoto, 'id'>[] }) => addSiteLogPhotos(id, photos) })

export const useSignSiteLog = () => useMutation({ mutationFn: ({ id, patch }: { id: string; patch: SiteLogPatch }) => signSiteLog(id, patch) })

export const useDeleteSiteLog = () => useMutation({ mutationFn: (id: string) => deleteSiteLogDraft(id) })
