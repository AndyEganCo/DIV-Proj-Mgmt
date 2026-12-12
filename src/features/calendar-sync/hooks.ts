import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getMyCalendars } from '@/data/api'

export const useMyCalendars = () => useQuery({ queryKey: ['calendars', 'mine'], queryFn: () => getMyCalendars() })

/** Mutation that toasts the api error. Store writes refresh queries on their own. */
export function useCalendarAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, success?: (r: R) => string | undefined) {
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: (r) => {
      const msg = success?.(r)
      if (msg) toast.success(msg)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong'),
  })
}

/** Save text as a file through a temporary link. */
export function downloadText(fileName: string, text: string, type = 'text/calendar;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
