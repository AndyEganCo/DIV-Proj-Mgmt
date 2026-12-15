/**
 * Project addresses use the D365 Project ID people know (/projects/HOWATLAN-0017325), not the
 * internal id. A project with no valid number keeps its id in the address. Old id links still
 * work: ProjectRefRoute sends them on to the number.
 *
 * Link builders only know a project's id, so the numbers live in a small lookup that the api
 * fills whenever it reads projects. Before it is filled a link falls back to the id, which the
 * route then redirects, so a link is never wrong, only one hop longer.
 */

/** Same rule as the projects.number check on the server: prefix, a dash, seven digits. */
export const PROJECT_NUMBER_RE = /^[A-Z][A-Z0-9]{1,11}-[0-9]{7}$/

export const isProjectNumber = (value: string | null | undefined): value is string => !!value && PROJECT_NUMBER_RE.test(value)

/** What goes in the address for this project: its D365 number, or its id when it has none. */
export function projectRef(p: { id: string; number?: string | null }): string {
  const n = p.number?.trim().toUpperCase()
  return isProjectNumber(n) ? n : p.id
}

/** A project's id and the address segment it goes by. */
export interface ProjectRefEntry {
  id: string
  ref: string
}

/**
 * The project an address segment names: an id, or a D365 number in any case. Ids win, so an
 * old id link always lands on its project. Returns null when no project matches.
 */
export function findProjectRef(entries: ProjectRefEntry[], segment: string): ProjectRefEntry | null {
  if (!segment) return null
  const byId = entries.find((e) => e.id === segment)
  if (byId) return byId
  const upper = segment.toUpperCase()
  return entries.find((e) => e.ref === upper) ?? null
}

const refById = new Map<string, string>()

/** Called by the api whenever it reads projects. */
export function rememberProjectRefs(projects: { id: string; number?: string | null }[]): void {
  for (const p of projects) refById.set(p.id, projectRef(p))
}

/** Test helper */
export function forgetProjectRefs(): void {
  refById.clear()
}

/**
 * The address segment for a project id: its number once known, otherwise the id itself.
 * Passing a number returns it unchanged.
 */
export function projectRefOf(id: string | null | undefined): string {
  if (!id) return ''
  return refById.get(id) ?? id
}

/** /projects/<number><rest>, for a project id. */
export function projectPath(id: string, rest = ''): string {
  return `/projects/${projectRefOf(id)}${rest}`
}

/**
 * Rewrites a stored app path (a notification link, say) so a /projects/<id> segment shows the
 * number. Anything else comes back unchanged.
 */
export function canonicalProjectPath(path: string): string {
  return path.replace(/^(\/(?:portal\/)?projects\/)([^/?#]+)/, (_, head: string, seg: string) => `${head}${projectRefOf(decodeSegment(seg))}`)
}

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg)
  } catch {
    return seg
  }
}

/** Swaps the project segment of a path, keeping everything after it. */
export function swapProjectSegment(pathname: string, from: string, to: string): string {
  const prefix = /^(.*?\/projects\/)([^/]+)(.*)$/.exec(pathname)
  if (!prefix) return pathname
  const [, head, seg, rest] = prefix
  let decoded = seg
  try {
    decoded = decodeURIComponent(seg)
  } catch {
    // keep the raw segment
  }
  return decoded === from ? `${head}${encodeURIComponent(to)}${rest}` : pathname
}
