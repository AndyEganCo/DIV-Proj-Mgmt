import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { getCurrentUser } from '@/data/api'

/**
 * One undo and redo history for every edit on the team schedule, kept for this
 * browser session. Each step knows how to take its change back and how to put
 * it back again, and both go through the normal api, so the same rights (and on
 * the beta, the same row level security) apply as for the edit itself.
 */
export interface UndoStep {
  id: number
  /** What the step did, read after "Undo" or "Redo": "move of Rack build to Jordan" */
  label: string
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
}

interface HistoryState {
  /** Whose edits these are. Signing in as someone else starts a fresh history. */
  ownerId: string | null
  past: UndoStep[]
  future: UndoStep[]
  /** An undo or redo is saving */
  busy: boolean
}

/** Enough to walk back a long session without holding on to stale rows forever */
export const UNDO_LIMIT = 50

let nextId = 1
let state: HistoryState = { ownerId: null, past: [], future: [], busy: false }
const listeners = new Set<() => void>()

function set(next: Partial<HistoryState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

const me = () => getCurrentUser()?.id ?? null

/** The history for whoever is signed in now */
function current(): HistoryState {
  if (state.ownerId !== me() && (state.past.length || state.future.length)) state = { ownerId: me(), past: [], future: [], busy: false }
  return state
}

/** Add a finished edit to the history. A new edit clears anything that could be redone. */
export function recordUndo(label: string, undo: () => Promise<unknown>, redo: () => Promise<unknown>): UndoStep {
  const step: UndoStep = { id: nextId++, label, undo, redo }
  const s = current()
  set({ ownerId: me(), past: [...s.past, step].slice(-UNDO_LIMIT), future: [] })
  return step
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

async function run(step: UndoStep, direction: 'undo' | 'redo'): Promise<boolean> {
  set({ busy: true })
  try {
    await step[direction]()
    return true
  } catch (e) {
    // The step no longer fits what is saved (someone changed or removed it, or the
    // server refused), so it leaves the history rather than fail again.
    toast.error(`Could not ${direction} ${step.label}`, { description: `${message(e)}. It is off the undo list.` })
    return false
  } finally {
    set({ busy: false })
  }
}

/** Take back the latest edit. Resolves true when it was undone. */
export async function undoLast(): Promise<boolean> {
  const s = current()
  const step = s.past.at(-1)
  if (!step || s.busy) return false
  set({ past: s.past.slice(0, -1) })
  const ok = await run(step, 'undo')
  if (ok) {
    set({ future: [...state.future, step] })
    toast(`Undone: ${step.label}`, { action: { label: 'Redo', onClick: () => void redoLast() } })
  }
  return ok
}

/** Put back the latest undone edit. Resolves true when it was redone. */
export async function redoLast(): Promise<boolean> {
  const s = current()
  const step = s.future.at(-1)
  if (!step || s.busy) return false
  set({ future: s.future.slice(0, -1) })
  const ok = await run(step, 'redo')
  if (ok) {
    set({ past: [...state.past, step] })
    toast(`Redone: ${step.label}`)
  }
  return ok
}

/**
 * The Undo button on an edit's own toast. The latest edit undoes like the top
 * bar button. An older one is undone on its own and leaves the history, since
 * later edits may sit on top of it.
 */
export async function undoStep(step: UndoStep): Promise<boolean> {
  const s = current()
  if (s.past.at(-1)?.id === step.id) return undoLast()
  if (s.busy) return false
  set({ past: s.past.filter((x) => x.id !== step.id) })
  const ok = await run(step, 'undo')
  if (ok) toast(`Undone: ${step.label}`)
  return ok
}

/** Tests and sign out */
export function clearUndoHistory() {
  set({ ownerId: me(), past: [], future: [], busy: false })
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

const snapshot = () => current()

export interface UndoHistory {
  canUndo: boolean
  canRedo: boolean
  busy: boolean
  /** "Undo move of Rack build to Jordan", or null when there is nothing */
  undoLabel: string | null
  redoLabel: string | null
}

export function useUndoHistory(): UndoHistory {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot)
  const top = s.past.at(-1)
  const next = s.future.at(-1)
  return {
    canUndo: !!top && !s.busy,
    canRedo: !!next && !s.busy,
    busy: s.busy,
    undoLabel: top ? `Undo ${top.label}` : null,
    redoLabel: next ? `Redo ${next.label}` : null,
  }
}
