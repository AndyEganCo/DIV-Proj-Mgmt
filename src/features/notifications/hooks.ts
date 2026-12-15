import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import type { Notification } from '@/data/types'
import {
  describeJobRun,
  jobRunTotal,
  listJobRuns,
  runDailyJobs,
  runDailyJobsIfDue,
  getMyNotificationPrefs,
  listMyNotifications,
  listOutbox,
  cloudConfigured,
  markAllNotificationsRead,
  markIssueNotificationsRead,
  markNotificationRead,
  sendDailyDigest,
  updateMyNotificationPrefs,
  type NotificationPrefs,
  type OutboxFilter,
} from '@/data/api'

const MINE = ['notifications', 'mine']

/**
 * Shares its key with the nav badge so both stay in step. On the beta, notices come from the
 * server as teammates work, so the bell checks again every minute and when the tab comes back.
 */
export const useMyNotifications = () =>
  useQuery({ queryKey: MINE, queryFn: listMyNotifications, refetchInterval: cloudConfigured() ? 60_000 : false, refetchOnWindowFocus: true })

/**
 * Marks read. The demo store refreshes every query on its own; on the beta the change is in
 * Supabase, so the list is updated here (at once, then from the server).
 */
function useMarking<T>(fn: (arg: T) => Promise<unknown>, apply: (list: Notification[], arg: T) => Notification[]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onMutate: (arg: T) => {
      const before = qc.getQueryData<Notification[]>(MINE)
      if (before) qc.setQueryData(MINE, apply(before, arg))
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: MINE }),
  })
}
const readWhere = (list: Notification[], hit: (n: Notification) => boolean) => list.map((n) => (hit(n) && !n.read ? { ...n, read: true } : n))

export const useMarkRead = () => useMarking((id: string) => markNotificationRead(id), (list, id) => readWhere(list, (n) => n.id === id))
export const useMarkAllRead = () => useMarking(() => markAllNotificationsRead(), (list) => readWhere(list, () => true))

/** Marks an issue's notices read when someone opens it. */
export function useReadIssueNotices(issueId: string | undefined, enabled: boolean) {
  const mark = useMarking(
    (id: string) => markIssueNotificationsRead(id),
    (list, id) => readWhere(list, (n) => n.link.endsWith(`/issues/${id}`)),
  )
  const { mutate } = mark
  useEffect(() => {
    if (enabled && issueId) mutate(issueId)
  }, [enabled, issueId, mutate])
}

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
