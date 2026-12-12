import type { DemoDatabase } from '../types'

const RACKS: [name: string, description: string, units: number][] = [
  ['AR-1', 'Main amp rack', 42],
  ['AR-2', 'DSP and network rack', 42],
  ['FOH-1', 'FOH rack', 16],
]

/** Three racks per project in its first rooms, splitting the rack mount BOM between them. Fixed values only. */
export function seedRacks(db: DemoDatabase) {
  db.projects.forEach((p) => {
    const rooms = db.locations.filter((l) => l.projectId === p.id)
    const bom = db.documents.find((d) => d.projectId === p.id && d.type === 'BOM')
    const lines = db.revisions.find((r) => r.id === bom?.currentRevisionId)?.bomLines ?? []
    RACKS.forEach(([name, description, units], i) => {
      const room = rooms[i % Math.max(1, rooms.length)]
      if (!room) return
      db.racks.push({
        id: `rack-${p.code.toLowerCase()}-${name.toLowerCase()}`,
        projectId: p.id,
        locationId: room.id,
        name,
        description,
        units,
        parts: lines.filter((_, k) => k % RACKS.length === i).map((l) => l.partNumber),
      })
    })
  })
}
