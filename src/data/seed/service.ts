import { shiftISO } from '@/lib/dates'
import { HANDOFF_ITEMS } from '../api/service'
import type { DemoDatabase, ServiceHandoff, Warranty } from '../types'

const SYSTEMS: [system: string, coverage: Warranty['coverage'], provider: string, years: number, terms: string][] = [
  ['PA / Loudspeakers', 'Manufacturer', 'L-Acoustics', 5, 'Parts, return to depot'],
  ['Audio DSP', 'Manufacturer', 'Biamp', 3, 'Advance replacement'],
  ['Video Switching', 'Manufacturer', 'Crestron', 3, 'Parts, advance replacement on DM NVX'],
  ['Display Walls', 'Manufacturer', 'Absen', 2, 'Modules and receiving cards, return to depot'],
  ['Control System', 'Diversified labor', 'Diversified', 1, 'Labor and programming fixes, next business day response'],
  ['Intercom', 'Manufacturer', 'Clear-Com', 2, 'Parts, return to depot'],
]

/**
 * P-1019, a small job closed out six weeks ago. Added before the status
 * report seed so it gets milestones and a billing log like every project.
 */
export function seedClosedOutProject(db: DemoDatabase, today: string) {
  const iso = (n: number) => shiftISO(today, n)
  if (!db.organizations.some((o) => o.id === 'org-cornerstone-chapel'))
    db.organizations.push({ id: 'org-cornerstone-chapel', name: 'Cornerstone Chapel', kind: 'client' })
  if (!db.contacts.some((c) => c.id === 'c-gary-whitman'))
    db.contacts.push({
      id: 'c-gary-whitman',
      name: 'Gary Whitman',
      email: 'gwhitman@cornerstonechapel.example',
      company: 'Cornerstone Chapel',
      role: 'Technical director',
    })
  const pid = 'p-p-1019'
  if (!db.projects.some((p) => p.id === pid)) {
    db.projects.push({
      id: pid,
      number: 'HOWATLAN-0020988',
      code: 'P-1019',
      name: 'Cornerstone Chapel AV Refresh',
      clientOrgId: 'org-cornerstone-chapel',
      siteAddress: '410 Peachtree Industrial Blvd, Suwanee, GA',
      region: 'Faith & Performance',
      stage: 'closeout',
      startDate: iso(-240),
      installDate: iso(-110),
      substantialCompletion: iso(-45),
      pmId: 'u-marcus-bell',
      sharePointUrl: 'https://diversified.sharepoint.example/sites/DPC/Projects/HOWATLAN-0020988',
      color: '#2F5D8A',
      contractValue: 684000,
      contractExecutedDate: iso(-250),
    })
    ;(
      [
        ['u-marcus-bell', 'pm'],
        ['u-sam-rivera', 'de'],
        ['u-ryan-feld', 'programmer'],
        ['u-wes-harlan', 'lead'],
        ['u-andy-egan', 'viewer'],
        ['u-dana-whitfield', 'viewer'],
      ] as const
    ).forEach(([userId, role]) => db.users.some((u) => u.id === userId) && db.projectMembers.push({ projectId: pid, userId, role }))
    ;['Sanctuary', 'FOH Booth', 'Amp Room', 'Fellowship Hall'].forEach((room, i) =>
      db.locations.push({ id: `loc-p-1019-${i}`, projectId: pid, building: 'Main Building', floor: i === 3 ? '1' : '2', room }),
    )
  }
}

/**
 * Hypercare on P-1019, plus
 * handoffs on the two jobs finishing commissioning. Fixed values only.
 */
export function seedService(db: DemoDatabase, today: string) {
  const iso = (n: number) => shiftISO(today, n)
  const pid = 'p-p-1019'
  const serviceLead = db.users.find((u) => u.id === 'u-paul-jensen')?.id ?? 'u-tasha-king'

  const plan: { code: string; done: number; accepted: boolean; lead: boolean; synced: boolean }[] = [
    { code: 'P-1019', done: 8, accepted: true, lead: true, synced: true },
    { code: 'P-1093', done: 5, accepted: false, lead: true, synced: true },
    { code: 'P-1057', done: 2, accepted: false, lead: false, synced: false },
  ]
  plan.forEach(({ code, done, accepted, lead, synced }) => {
    const p = db.projects.find((x) => x.code === code)
    if (!p) return
    const completion = p.substantialCompletion
    const h: ServiceHandoff = {
      projectId: p.id,
      serviceLeadId: lead ? serviceLead : null,
      items: HANDOFF_ITEMS.map((it, i) => ({
        ...it,
        done: i < done,
        doneById: i < done ? p.pmId : null,
        doneAt: i < done ? `${iso(-20 + i)}T16:00:00.000Z` : null,
      })),
      acceptedById: accepted ? serviceLead : null,
      acceptedAt: accepted ? `${shiftISO(completion, 3)}T15:00:00.000Z` : null,
      hypercareStart: synced ? completion : null,
      hypercareEnd: synced ? shiftISO(completion, 90) : null,
      d365SyncedAt: synced ? `${iso(-1)}T06:00:00.000Z` : null,
    }
    db.serviceHandoffs.push(h)
    SYSTEMS.forEach(([system, coverage, provider, years, terms], i) => {
      if (code !== 'P-1019' && i > 3) return
      db.warranties.push({
        id: `w-${code.toLowerCase()}-${i}`,
        projectId: p.id,
        system,
        coverage,
        provider,
        start: completion,
        end: shiftISO(completion, Math.round(365 * years)),
        terms,
      })
    })
  })
  // Diversified labor warranty on every system for a year, and an extended plan on P-1019
  const cs = db.projects.find((x) => x.id === pid)
  if (cs) {
    db.warranties.push(
      {
        id: 'w-p-1019-labor',
        projectId: pid,
        system: 'Audio DSP',
        coverage: 'Diversified labor',
        provider: 'Diversified',
        start: cs.substantialCompletion,
        end: shiftISO(cs.substantialCompletion, 60),
        terms: 'Workmanship, first 60 days after completion',
      },
      {
        id: 'w-p-1019-esp',
        projectId: pid,
        system: 'Video Switching',
        coverage: 'Extended service plan',
        provider: 'Diversified',
        start: cs.substantialCompletion,
        end: shiftISO(cs.substantialCompletion, 365 * 3),
        terms: 'Annual preventive maintenance visit, 4 hour remote response',
      },
    )
    db.serviceTickets.push(
      {
        id: 'svc-1',
        projectId: pid,
        number: 'SVC-4101',
        title: 'Left fill speaker crackles at high level',
        system: 'PA / Loudspeakers',
        priority: 'High',
        status: 'Resolved',
        reportedBy: 'Gary Whitman',
        assigneeId: 'u-wes-harlan',
        inWarranty: true,
        openedAt: `${iso(-30)}T14:10:00.000Z`,
        scheduledFor: iso(-28),
        resolvedAt: `${iso(-28)}T19:00:00.000Z`,
      },
      {
        id: 'svc-2',
        projectId: pid,
        number: 'SVC-4102',
        title: 'Touch panel loses the room preset after a power cycle',
        system: 'Control System',
        priority: 'Medium',
        status: 'Resolved',
        reportedBy: 'Gary Whitman',
        assigneeId: 'u-ryan-feld',
        inWarranty: true,
        openedAt: `${iso(-18)}T13:00:00.000Z`,
        scheduledFor: null,
        resolvedAt: `${iso(-16)}T17:30:00.000Z`,
      },
      {
        id: 'svc-3',
        projectId: pid,
        number: 'SVC-4103',
        title: 'Stream encoder drops audio on Sunday morning feed',
        system: 'Streaming Encoders',
        priority: 'High',
        status: 'Scheduled',
        reportedBy: 'Gary Whitman',
        assigneeId: 'u-ryan-feld',
        inWarranty: false,
        openedAt: `${iso(-2)}T15:45:00.000Z`,
        scheduledFor: iso(2),
        resolvedAt: null,
      },
      {
        id: 'svc-4',
        projectId: pid,
        number: 'SVC-4104',
        title: 'Add a second wireless mic for the youth room',
        system: 'Audio DSP',
        priority: 'Low',
        status: 'Open',
        reportedBy: 'Gary Whitman',
        assigneeId: null,
        inWarranty: false,
        openedAt: `${iso(-1)}T12:20:00.000Z`,
        scheduledFor: null,
        resolvedAt: null,
      },
    )
  }
}
