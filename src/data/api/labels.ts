import { latency, read } from '../store'
import type { BomLine, DemoDatabase, Id, Issue, Location, Project, Rack, ShipmentStatus } from '../types'
import { checklistProgress } from './checklists'
import { isClosed, issueNumber } from './issues'

/**
 * QR labels for rooms and racks. A label encodes /scan/room/<id> or
 * /scan/rack/<id>; scanning opens a phone page with that spot's open issues,
 * checklists and gear, and a button to log an issue already placed there.
 */

export type ScanKind = 'room' | 'rack'

export interface LabelTarget {
  kind: ScanKind
  id: Id
  /** Big text on the label: room name or rack name */
  name: string
  /** Small text: building, floor, and the rack description */
  detail: string
  path: string
}

export const scanPath = (kind: ScanKind, id: Id) => `/scan/${kind}/${id}`

export function labelTargets(db: Pick<DemoDatabase, 'locations' | 'racks'>, projectId: Id): LabelTarget[] {
  const rooms = db.locations.filter((l) => l.projectId === projectId)
  const out: LabelTarget[] = []
  for (const l of rooms) {
    out.push({ kind: 'room', id: l.id, name: l.room, detail: `${l.building}, floor ${l.floor}`, path: scanPath('room', l.id) })
    for (const r of db.racks.filter((x) => x.locationId === l.id))
      out.push({ kind: 'rack', id: r.id, name: r.name, detail: `${r.description}, ${l.room}`, path: scanPath('rack', r.id) })
  }
  return out
}

export async function listLabelTargets(projectId: Id): Promise<LabelTarget[]> {
  await latency()
  return labelTargets(read(), projectId)
}

export type GearStatus = ShipmentStatus | 'Not ordered'

export interface GearRow extends BomLine {
  status: GearStatus
  poNumber: string | null
}

export interface ScanView {
  kind: ScanKind
  project: Pick<Project, 'id' | 'code' | 'name'>
  location: Location
  rack: Rack | null
  racksHere: Rack[]
  openIssues: { id: Id; number: string; title: string; status: Issue['status']; priority: Issue['priority']; dueDate: string | null }[]
  closedIssues: number
  checklists: { id: Id; name: string; percent: number; failed: number }[]
  gear: GearRow[]
}

const SHIP_RANK: Record<ShipmentStatus, number> = { Received: 5, Delivered: 4, 'In Transit': 3, Shipped: 3, Delayed: 2, Ordered: 1 }

/** Where a BOM line stands: the best shipment status of PO lines for the same part and room */
export function gearStatus(db: DemoDatabase, projectId: Id, line: BomLine): { status: GearStatus; poNumber: string | null } {
  const pos = db.purchaseOrders.filter((p) => p.projectId === projectId)
  let best: { status: GearStatus; poNumber: string | null; rank: number } = { status: 'Not ordered', poNumber: null, rank: 0 }
  for (const pl of db.poLines.filter((l) => l.partNumber === line.partNumber && pos.some((p) => p.id === l.poId))) {
    const ship = db.shipments.find((s) => s.lineIds.includes(pl.id))
    const status: ShipmentStatus = ship?.status ?? 'Ordered'
    const rank = SHIP_RANK[status] + (pl.room === line.room ? 10 : 0)
    if (rank > best.rank) best = { status, poNumber: pos.find((p) => p.id === pl.poId)?.number ?? null, rank }
  }
  return { status: best.status, poNumber: best.poNumber }
}

/** Pure, exported for tests */
export function buildScanView(db: DemoDatabase, kind: ScanKind, id: Id): ScanView | null {
  const rack = kind === 'rack' ? (db.racks.find((r) => r.id === id) ?? null) : null
  const locationId = kind === 'rack' ? rack?.locationId : id
  const location = db.locations.find((l) => l.id === locationId)
  if (!location) return null
  const project = db.projects.find((p) => p.id === location.projectId)
  if (!project) return null
  const issues = db.issues.filter((i) => i.locationId === location.id)
  const open = issues
    .filter((i) => !isClosed(i.status))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    .map((i) => ({ id: i.id, number: issueNumber(i.seq), title: i.title, status: i.status, priority: i.priority, dueDate: i.dueDate }))
  const checklists = db.checklists
    .filter((c) => c.projectId === project.id && (c.locationId === location.id || c.locationId === null))
    .map((c) => {
      const p = checklistProgress(c.items)
      return { id: c.id, name: c.scope ? `${c.name}, ${c.scope}` : c.name, percent: p.percent, failed: p.failed }
    })
  const bom = db.documents.find((d) => d.projectId === project.id && d.type === 'BOM')
  const lines = (db.revisions.find((r) => r.id === bom?.currentRevisionId)?.bomLines ?? []).filter((l) =>
    rack ? rack.parts.includes(l.partNumber) : l.room === location.room,
  )
  return {
    kind,
    project: { id: project.id, code: project.code, name: project.name },
    location,
    rack,
    racksHere: db.racks.filter((r) => r.locationId === location.id),
    openIssues: open,
    closedIssues: issues.length - open.length,
    checklists,
    gear: lines.map((l) => ({ ...l, ...gearStatus(db, project.id, l) })),
  }
}

export async function getScanView(kind: ScanKind, id: Id): Promise<ScanView | null> {
  await latency()
  return buildScanView(read(), kind, id)
}
