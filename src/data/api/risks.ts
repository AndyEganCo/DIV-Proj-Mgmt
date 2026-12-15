import { now, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, Risk, RiskCategory, RiskStatus, User } from '../types'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Risk register. Score is likelihood times impact on the usual 5 by 5 grid.
 * Open high risks feed project health on the dashboard (see projectHealth).
 */

export type RiskLevel = 'High' | 'Medium' | 'Low'

export const riskScore = (r: Pick<Risk, 'likelihood' | 'impact'>) => r.likelihood * r.impact

/** 15 and up is High, 8 to 14 Medium, under 8 Low */
export function riskLevel(score: number): RiskLevel {
  if (score >= 15) return 'High'
  if (score >= 8) return 'Medium'
  return 'Low'
}

export const isOpenRisk = (r: Pick<Risk, 'status'>) => r.status !== 'Closed'

export const LIKELIHOOD_LABEL = ['', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'] as const
export const IMPACT_LABEL = ['', 'Minor', 'Moderate', 'Significant', 'Major', 'Severe'] as const

/** Open risks that count against project health */
export function highOpenRisks(db: Pick<DemoDatabase, 'risks'>, projectId: Id): Risk[] {
  return db.risks.filter((r) => r.projectId === projectId && isOpenRisk(r) && riskLevel(riskScore(r)) === 'High')
}

export interface RiskRow extends Risk {
  code: string
  score: number
  level: RiskLevel
  owner: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  /** Mitigation date passed and still open */
  overdue: boolean
}

export interface RiskRegister {
  rows: RiskRow[]
  /** grid[likelihood - 1][impact - 1] = open risk count */
  grid: number[][]
  totals: { open: number; high: number; mitigating: number; closed: number; overdue: number }
}

export const riskCode = (seq: number) => `R-${String(seq).padStart(2, '0')}`

/** Pure, exported for tests */
export function buildRiskRegister(db: DemoDatabase, projectId: Id, today: string): RiskRegister {
  const rows: RiskRow[] = db.risks
    .filter((r) => r.projectId === projectId)
    .map((r) => {
      const owner = db.users.find((u) => u.id === r.ownerId)
      const score = riskScore(r)
      return {
        ...r,
        code: riskCode(r.seq),
        score,
        level: riskLevel(score),
        owner: owner ? { id: owner.id, name: owner.name, avatarColor: owner.avatarColor } : null,
        overdue: isOpenRisk(r) && !!r.dueDate && r.dueDate < today,
      }
    })
    .sort((a, b) => Number(isOpenRisk(b)) - Number(isOpenRisk(a)) || b.score - a.score || a.seq - b.seq)
  const grid = Array.from({ length: 5 }, () => Array(5).fill(0) as number[])
  rows.filter(isOpenRisk).forEach((r) => grid[r.likelihood - 1][r.impact - 1]++)
  const open = rows.filter(isOpenRisk)
  return {
    rows,
    grid,
    totals: {
      open: open.length,
      high: open.filter((r) => r.level === 'High').length,
      mitigating: rows.filter((r) => r.status === 'Mitigating').length,
      closed: rows.filter((r) => r.status === 'Closed').length,
      overdue: open.filter((r) => r.overdue).length,
    },
  }
}

export async function getRiskRegister(projectId: Id): Promise<RiskRegister> {
  await latency()
  return buildRiskRegister(read(), projectId, todayISO())
}

export interface RiskInput {
  title: string
  description: string
  category: RiskCategory
  likelihood: number
  impact: number
  ownerId: Id
  mitigation: string
  status: RiskStatus
  dueDate: string | null
}

const clamp = (n: number) => Math.min(5, Math.max(1, Math.round(n)))
const TRACKED: (keyof RiskInput)[] = ['title', 'category', 'likelihood', 'impact', 'ownerId', 'mitigation', 'status', 'dueDate']

function notifyOwner(db: DemoDatabase, risk: Risk, actorId: Id, verb: string) {
  const project = db.projects.find((p) => p.id === risk.projectId)
  notify(db, {
    event: 'risk.assigned',
    recipientIds: [risk.ownerId],
    actorId,
    title: `${project?.code ?? ''} ${riskCode(risk.seq)} ${verb}: ${risk.title}`,
    body: `Score ${riskScore(risk)} (${riskLevel(riskScore(risk)).toLowerCase()}). Mitigation: ${risk.mitigation || 'not set yet'}`,
    link: `/projects/${projectRefOf(risk.projectId)}/risks?risk=${risk.id}`,
    projectId: risk.projectId,
  })
}

export async function createRisk(projectId: Id, input: RiskInput): Promise<Risk> {
  await latency()
  const me = requireCurrentUser()
  if (!input.title.trim()) throw new Error('Give the risk a title')
  return write((db) => {
    const at = now().toISOString()
    const seq = Math.max(0, ...db.risks.filter((r) => r.projectId === projectId).map((r) => r.seq)) + 1
    const risk: Risk = {
      id: newId('rk'),
      projectId,
      seq,
      ...input,
      title: input.title.trim(),
      likelihood: clamp(input.likelihood),
      impact: clamp(input.impact),
      createdAt: at,
      createdById: me.id,
      updatedAt: at,
    }
    db.risks.push(risk)
    db.activity.push({ id: newId('a'), entity: 'risk', entityId: risk.id, projectId, actorId: me.id, action: 'created', at })
    notifyOwner(db, risk, me.id, 'assigned to you')
    return risk
  })
}

export async function updateRisk(id: Id, patch: Partial<RiskInput>): Promise<Risk> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const risk = db.risks.find((r) => r.id === id)
    if (!risk) throw new Error('Risk not found')
    const at = now().toISOString()
    const next: Partial<RiskInput> = { ...patch }
    if (next.likelihood !== undefined) next.likelihood = clamp(next.likelihood)
    if (next.impact !== undefined) next.impact = clamp(next.impact)
    const ownerChanged = next.ownerId !== undefined && next.ownerId !== risk.ownerId
    for (const field of TRACKED) {
      if (!(field in next)) continue
      const before = risk[field]
      const after = next[field]
      if (before === after) continue
      db.activity.push({
        id: newId('a'),
        entity: 'risk',
        entityId: id,
        projectId: risk.projectId,
        actorId: me.id,
        action: 'updated',
        field,
        oldValue: before === null ? null : String(before),
        newValue: after === null || after === undefined ? null : String(after),
        at,
      })
    }
    Object.assign(risk, next, { updatedAt: at })
    if (ownerChanged) notifyOwner(db, risk, me.id, 'assigned to you')
    return risk
  })
}

export async function getRiskHistory(id: Id) {
  await latency()
  const db = read()
  return db.activity
    .filter((a) => a.entity === 'risk' && a.entityId === id)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => ({ ...a, actorName: db.users.find((u) => u.id === a.actorId)?.name ?? 'Someone' }))
}
