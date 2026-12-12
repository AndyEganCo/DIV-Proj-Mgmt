import { useMutation, useQuery } from '@tanstack/react-query'
import {
  getMyNotificationPrefs,
  listMyNotifications,
  listOutbox,
  markAllNotificationsRead,
  markNotificationRead,
  sendDailyDigest,
  updateMyNotificationPrefs,
  type NotificationPrefs,
  type OutboxFilter,
} from '@/data/api'

/** Shares its key with the side nav badge so both stay in step. */
export const useMyNotifications = () => useQuery({ queryKey: ['notifications', 'mine'], queryFn: listMyNotifications })
export const useMarkRead = () => useMutation({ mutationFn: markNotificationRead })
export const useMarkAllRead = () => useMutation({ mutationFn: markAllNotificationsRead })

export const useMyNotificationPrefs = () => useQuery({ queryKey: ['notificationPrefs', 'mine'], queryFn: getMyNotificationPrefs })
export const useUpdateNotificationPrefs = () =>
  useMutation({ mutationFn: (patch: Partial<NotificationPrefs>) => updateMyNotificationPrefs(patch) })

export const useOutbox = (filter: OutboxFilter) => useQuery({ queryKey: ['outbox', filter], queryFn: () => listOutbox(filter) })
export const useSendDailyDigest = () => useMutation({ mutationFn: sendDailyDigest })
