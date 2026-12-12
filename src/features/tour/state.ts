import { useSyncExternalStore } from 'react'

/**
 * Guided tour progress. Kept in localStorage so the tour survives a persona
 * switch and a page reload. UI state only, so it lives outside the demo store.
 */
const KEY = 'dph.tour'
const listeners = new Set<() => void>()

export function getTourStep(): number | null {
  const raw = localStorage.getItem(KEY)
  if (raw === null) return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export function setTourStep(step: number | null) {
  if (step === null) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, String(step))
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useTourStep() {
  return useSyncExternalStore(subscribe, getTourStep, () => null)
}
