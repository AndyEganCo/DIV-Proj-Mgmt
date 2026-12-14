import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import {
  describeJobRun,
  jobRunTotal,
  listJobRuns,
  runDailyJobs,
  runDailyJobsIfDue,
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

export const useJobRuns = () => useQuery({ queryKey: ['jobRuns'], queryFn: () => listJobRuns() })
export const useRunDailyJobs = () => useMutation({ mutationFn: () => runDailyJobs() })

/**
 * Stands in for the 7 AM cron in the demo: the first time anyone opens the app
 * on a new day, the reminder job runs once and says what went out.
 */
export function useDailyJobsOnLoad(enabled = true) {
  const client = useQueryClient()
  const started = useRef(false)
  useEffect(() => {
    if (!enabled || started.current) return
    started.current = true
    const go = () =>
      runDailyJobsIfDue()
        .then((run) => {
          if (!run) return
          // A query that was still loading when the job wrote kept its old answer; fetch again
          void client.invalidateQueries()
          if (jobRunTotal(run) > 0)
            toast(`Morning reminders went out: ${describeJobRun(run)}`, { description: 'The daily job runs at 7 AM. Every message is in the outbox.' })
        })
        .catch(() => {
          // A missed demo run waits for tomorrow or the admin button
        })
    // Let the first screen finish loading so the bell and lists pick up the new reminders
    const whenIdle = () => (client.isFetching() ? setTimeout(whenIdle, 50) : void go())
    setTimeout(whenIdle, 50)
  }, [client, enabled])
}
