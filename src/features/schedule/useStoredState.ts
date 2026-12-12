import { useCallback, useState, type SetStateAction } from 'react'

/** useState that remembers its value in localStorage, for view settings like zoom and collapsed teams. */
export function useStoredState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (next: SetStateAction<T>) =>
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
        try {
          localStorage.setItem(key, JSON.stringify(v))
        } catch {
          // private mode or full storage: keep it in memory only
        }
        return v
      }),
    [key],
  )
  return [value, set] as const
}
