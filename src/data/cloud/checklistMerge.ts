import type { Checklist, ChecklistItem } from '../types'

const json = (v: unknown) => JSON.stringify(v ?? null)

/**
 * A checklist came back from the server while this person kept ticking it. Keeps every change
 * made since the save was sent, on top of the server's copy, so nothing is lost and the next save
 * sends only those changes:
 *  - a task unchanged since the save takes the server's version (other people's ticks, new rev)
 *  - a task changed since the save keeps this person's values, on the server's rev
 *  - tasks only the server has (added by someone else) are added, unless removed here
 *  - sign offs follow the server unless they changed here since the save
 * The server checks it all again (private.checklist_guard), so this only has to be fair, not safe.
 */
export function rebaseChecklist(local: Checklist, server: Checklist, sent: Checklist): Checklist {
  const serverItems = new Map((server.items ?? []).map((i) => [i.id, i]))
  const sentItems = new Map((sent.items ?? []).map((i) => [i.id, i]))
  const sentRemoved = new Set(sent.removedItemIds ?? [])
  const removed = (local.removedItemIds ?? []).filter((id) => !sentRemoved.has(id))
  const removedNow = new Set(local.removedItemIds ?? [])

  const items: ChecklistItem[] = local.items.map((mine) => {
    const theirs = serverItems.get(mine.id)
    if (!theirs) return mine
    const before = sentItems.get(mine.id)
    if (before && json(before) === json(mine)) return theirs
    return { ...mine, rev: theirs.rev ?? 0 }
  })
  const have = new Set(items.map((i) => i.id))
  for (const theirs of server.items ?? []) {
    if (!have.has(theirs.id) && !removedNow.has(theirs.id)) items.push(theirs)
  }

  const signoffs = json(local.signoffs) === json(sent.signoffs) ? server.signoffs : local.signoffs
  return { ...server, items, signoffs, removedItemIds: removed }
}
