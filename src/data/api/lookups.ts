import { latency, read } from '../store'
import type { Id, LookupListName } from '../types'

export async function listLookup(list: LookupListName, projectId?: Id): Promise<string[]> {
  await latency()
  return read()
    .lookups.filter((l) => l.list === list && (l.projectId === null || l.projectId === projectId))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => l.value)
}
