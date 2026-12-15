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
 *  - the order follows the server (someone else may have moved tasks) unless tasks were moved
 *    here since the save; then this person's order stays, on the server's orderRev
 * The server checks it all again (private.checklist_guard), so this only has to be fair, not safe.
 */
export function rebaseChecklist(local: Checklist, server: Checklist, sent: Checklist): Checklist {
  const serverItems = new Map((server.items ?? []).map((i) => [i.id, i]))
  const sentItems = new Map((sent.items ?? []).map((i) => [i.id, i]))
  const sentRemoved = new Set(sent.removedItemIds ?? [])
  const removed = (local.removedItemIds ?? []).filter((id) => !sentRemoved.has(id))
  const removedNow = new Set(local.removedItemIds ?? [])

  const pick = (mine: ChecklistItem): ChecklistItem => {
    const theirs = serverItems.get(mine.id)
    if (!theirs) return mine
    const before = sentItems.get(mine.id)
    if (before && json(before) === json(mine)) return theirs
    return { ...mine, rev: theirs.rev ?? 0 }
  }
  const localById = new Map(local.items.map((i) => [i.id, i]))
  // Compare only tasks both copies hold, so adding or deleting a task here is not a move
  const orderOf = (items: ChecklistItem[], keep: Map<string, unknown>) =>
    items.filter((i) => keep.has(i.id)).map((i) => `${i.id}:${i.sectionId}`).join(',')
  const movedHere = orderOf(local.items, sentItems) !== orderOf(sent.items ?? [], localById)

  let items: ChecklistItem[]
  if (movedHere) {
    items = local.items.map(pick)
    const have = new Set(items.map((i) => i.id))
    for (const theirs of server.items ?? []) {
      if (!have.has(theirs.id) && !removedNow.has(theirs.id)) items.push(theirs)
    }
  } else {
    items = []
    for (const theirs of server.items ?? []) {
      const mine = localById.get(theirs.id)
      if (mine) items.push(pick(mine))
      else if (!removedNow.has(theirs.id)) items.push(theirs)
    }
    // Tasks added here after the save went out
    const have = new Set(items.map((i) => i.id))
    for (const mine of local.items) if (!have.has(mine.id) && !sentItems.has(mine.id)) items.push(mine)
  }

  const signoffs = json(local.signoffs) === json(sent.signoffs) ? server.signoffs : local.signoffs
  return { ...server, items, signoffs, removedItemIds: removed }
}
