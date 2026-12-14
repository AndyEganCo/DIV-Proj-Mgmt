import type { Id, ISODate, Project } from './types'

/**
 * Placeholder projects for work that is not a D365 project: Presales, Internal,
 * Training and Other. A PM picks one in place of a project on a booking request or
 * a booking. Fixed ids so the demo seed and the beta database agree.
 */
export const INTERNAL_PROJECTS = [
  { id: 'p-internal-presales', number: 'PRESALES-0000001', name: 'Presales' },
  { id: 'p-internal-internal', number: 'INTERNAL-0000001', name: 'Internal' },
  { id: 'p-internal-training', number: 'TRAINING-0000001', name: 'Training' },
  { id: 'p-internal-other', number: 'OTHER-0000001', name: 'Other' },
] as const

const IDS = new Set<string>(INTERNAL_PROJECTS.map((p) => p.id))

export function isInternalProject(id: Id | null | undefined): boolean {
  return !!id && IDS.has(id)
}

/** How a project reads in a picker: "Presales" for a placeholder, "HOWATLAN-0021142 Harbor Point" otherwise. */
export function projectOptionLabel(p: { id: Id; code: string; name: string }): string {
  return isInternalProject(p.id) ? p.name : `${p.code} ${p.name}`
}

/** Placeholders first, in their fixed order, then the rest as given. */
export function internalFirst<T extends { id: Id }>(list: T[]): T[] {
  const order = (id: Id) => INTERNAL_PROJECTS.findIndex((p) => p.id === id)
  return [...list.filter((p) => isInternalProject(p.id)).sort((a, b) => order(a.id) - order(b.id)), ...list.filter((p) => !isInternalProject(p.id))]
}

/** The placeholder record for an id, or null. The beta database holds real rows; the demo makes them up here. */
export function internalProjectRecord(id: Id | null | undefined, today: ISODate): Project | null {
  return internalProjectRecords(today).find((p) => p.id === id) ?? null
}

/** The list plus any placeholder it is missing, placeholders first. */
export function withInternalProjects<T extends { id: Id }>(list: T[], make: (p: Project) => T, today: ISODate): T[] {
  const have = new Set(list.map((p) => p.id))
  return internalFirst([...list, ...internalProjectRecords(today).filter((p) => !have.has(p.id)).map(make)])
}

export function internalProjectRecords(today: ISODate): Project[] {
  return INTERNAL_PROJECTS.map((p) => ({
    id: p.id,
    number: p.number,
    code: p.name,
    name: p.name,
    clientOrgId: 'org-div',
    siteAddress: '',
    region: 'Faith & Performance',
    stage: 'engineering',
    startDate: today,
    installDate: today,
    substantialCompletion: today,
    pmId: '',
    sharePointUrl: '',
    color: '#141A55',
  }))
}
