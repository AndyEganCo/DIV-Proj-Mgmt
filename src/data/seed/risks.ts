import { shiftISO } from '@/lib/dates'
import type { DemoDatabase, Risk, RiskCategory, RiskStatus } from '../types'

type RiskRow = [
  title: string,
  category: RiskCategory,
  likelihood: number,
  impact: number,
  ownerRole: 'pm' | 'de' | 'lead' | 'programmer',
  mitigation: string,
  status: RiskStatus,
  dueOffset: number | null,
  description: string,
]

const COMMON: RiskRow[] = [
  [
    'Long lead LED processor slips past install',
    'Supply chain',
    3,
    4,
    'pm',
    'Confirm ship date weekly with the vendor. Hold a loaner from the rental pool if it slips past rough in.',
    'Mitigating',
    10,
    'Vendor quoted 10 to 12 weeks. Any slip pushes wall commissioning.',
  ],
  [
    'GC drywall schedule compresses rack install',
    'Schedule',
    4,
    3,
    'lead',
    'Ask the GC for a two week look ahead every Monday. Stage racks off site so they can drop in fast.',
    'Open',
    7,
    'Drywall in the FOH and amp room is running behind the GC baseline.',
  ],
  [
    'Owner IT VLAN and multicast config not ready',
    'Client',
    3,
    4,
    'de',
    'Send the network requirements doc again with a sign off date. Book a call with owner IT.',
    'Open',
    5,
    'Dante and NVX need IGMP snooping and QoS on owner switches before commissioning.',
  ],
  [
    'Structural approval for speaker rigging',
    'Technical',
    2,
    5,
    'de',
    'Structural engineer reviewing point loads. Have a ground stack fallback drawn.',
    'Mitigating',
    14,
    'Main hang points need a stamped letter before the lift can be scheduled.',
  ],
  [
    'Labor overrun on cable pull',
    'Cost',
    3,
    2,
    'pm',
    'Track pulled footage daily against the pull sheet. Flag at 80 percent of budgeted hours.',
    'Open',
    null,
    'Ceiling access is tighter than the walk showed.',
  ],
  [
    'Programmer availability during commissioning week',
    'Schedule',
    2,
    3,
    'pm',
    'Request the booking now and name a backup programmer.',
    'Closed',
    null,
    'Programming is booked on two other jobs the same sprint.',
  ],
]

/** Extra risks for the demo's hero project so its health shows the risk reason */
const HERO: RiskRow[] = [
  [
    'Balcony power not on the electrical drawings',
    'Site',
    4,
    4,
    'lead',
    'RFI to the EC with photos. Price temporary power as a CO if it is not in their scope.',
    'Open',
    3,
    'Found on the walk: no circuits for the balcony delay speakers or the follow spot.',
  ],
]

/**
 * Seeds a short register on every project past handoff. Fixed values only, so
 * nothing here moves the random stream for later seed data.
 */
export function seedRisks(db: DemoDatabase, today: string) {
  db.projects.forEach((p, pi) => {
    if (p.stage === 'handoff') return
    const team = db.projectMembers.filter((m) => m.projectId === p.id)
    const owner = (role: RiskRow[4]) => team.find((m) => m.role === role)?.userId ?? p.pmId
    const rows = [...(p.code === 'P-1042' ? HERO : []), ...COMMON.filter((_, i) => (i + pi) % 3 !== 0)]
    rows.forEach(([title, category, likelihood, impact, role, mitigation, status, dueOffset, description], i) => {
      const created = `${shiftISO(today, -30 + i * 3)}T14:00:00.000Z`
      const risk: Risk = {
        id: `rk-${p.code.toLowerCase()}-${i + 1}`,
        projectId: p.id,
        seq: i + 1,
        title,
        description,
        category,
        likelihood,
        impact,
        ownerId: owner(role),
        mitigation,
        status,
        dueDate: dueOffset === null ? null : shiftISO(today, dueOffset),
        createdAt: created,
        createdById: p.pmId,
        updatedAt: created,
      }
      db.risks.push(risk)
      db.activity.push({ id: `a-${risk.id}-c`, entity: 'risk', entityId: risk.id, projectId: p.id, actorId: p.pmId, action: 'created', at: created })
    })
  })
}
