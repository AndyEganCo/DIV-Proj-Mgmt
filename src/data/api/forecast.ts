import { daysPast, formatDate, shiftISO, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { DemoDatabase, Id, ProjectStage, User, WorkType } from '../types'
import { isClosed } from './issues'
import { computeWeekLoad, weekStartOf } from './scheduling'
import { isArrived, shipmentLateness } from './shipping'

/**
 * Portfolio forecasting: who is free over the next quarter, by skill, and
 * which projects are trending past their completion date and why.
 * Plain arithmetic on bookings, milestones and issue burn so leadership can
 * check the math; a model can replace it later behind the same shape.
 */

export const SKILL_GROUPS: { key: string; label: string; workTypes: WorkType[] }[] = [
  { key: 'design', label: 'Design (DI and IFC)', workTypes: ['CD DI', 'FP DI', 'CD IFC', 'FP IFC'] },
  { key: 'programming', label: 'Programming', workTypes: ['Programming'] },
  { key: 'commissioning', label: 'Commissioning', workTypes: ['Commissioning'] },
  { key: 'field', label: 'Field and site', workTypes: ['On Site', 'Site Visit', 'Punch List'] },
  { key: 'docs', label: 'BOM, redlines and As Built', workTypes: ['BOM Review', 'Redlines', 'As Built'] },
]

export interface CapacityCell {
  weekStart: string
  /** Free people, in full time equivalents for the week */
  freeFte: number
  people: number
}

export interface SkillForecast {
  key: string
  label: string
  people: number
  weeks: CapacityCell[]
  /** Average free FTE across the window */
  avgFree: number
}

export interface ForecastFreePerson {
  user: Pick<User, 'id' | 'name' | 'title' | 'avatarColor' | 'region'>
  freeDays: number
  /** First week with at least 3 free days */
  firstOpenWeek: string | null
  skills: WorkType[]
}

export type SlipLevel = 'On plan' | 'Watch' | 'Likely to slip'

export interface ProjectForecast {
  id: Id
  code: string
  name: string
  stage: ProjectStage
  planned: string
  forecast: string
  slipDays: number
  level: SlipLevel
  reasons: string[]
}

export interface PortfolioForecast {
  weeks: string[]
  skills: SkillForecast[]
  freePeople: ForecastFreePerson[]
  projects: ProjectForecast[]
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Pure, exported for tests */
export function forecastCapacity(db: DemoDatabase, today: string, weeks = 13): Pick<PortfolioForecast, 'weeks' | 'skills' | 'freePeople'> {
  const start = weekStartOf(shiftISO(today, 7))
  const mondays = Array.from({ length: weeks }, (_, i) => shiftISO(start, i * 7))
  // People the schedule actually books. Crews not on the engineering schedule would read as always free.
  const booked = new Set(db.assignments.map((a) => a.userId))
  const staff = db.users.filter((u) => u.skills.length > 0 && booked.has(u.id))
  const active = db.assignments.filter((a) => a.status !== 'Complete')
  const freeByUserWeek = new Map<string, number>()
  for (const u of staff)
    for (const w of mondays) {
      const load = computeWeekLoad(u, w, active, db.timeOff)
      freeByUserWeek.set(`${u.id}|${w}`, Math.max(0, load.availableDays - load.bookedDays))
    }

  const skills = SKILL_GROUPS.map((g) => {
    const people = staff.filter((u) => u.skills.some((s) => g.workTypes.includes(s)))
    const cells = mondays.map((w) => ({
      weekStart: w,
      people: people.length,
      freeFte: round1(people.reduce((n, u) => n + (freeByUserWeek.get(`${u.id}|${w}`) ?? 0), 0) / 5),
    }))
    return {
      key: g.key,
      label: g.label,
      people: people.length,
      weeks: cells,
      avgFree: round1(cells.reduce((n, c) => n + c.freeFte, 0) / Math.max(1, cells.length)),
    }
  })

  const freePeople = staff
    .map((u) => {
      const free = mondays.map((w) => freeByUserWeek.get(`${u.id}|${w}`) ?? 0)
      const firstIdx = free.findIndex((d) => d >= 3)
      return {
        user: { id: u.id, name: u.name, title: u.title, avatarColor: u.avatarColor, region: u.region },
        freeDays: round1(free.reduce((a, b) => a + b, 0)),
        firstOpenWeek: firstIdx >= 0 ? mondays[firstIdx] : null,
        skills: u.skills,
      }
    })
    .filter((p) => p.freeDays >= 5)
    .sort((a, b) => b.freeDays - a.freeDays || a.user.name.localeCompare(b.user.name))

  return { weeks: mondays, skills, freePeople }
}

const CAP = 90

/** Pure, exported for tests */
export function forecastProjects(db: DemoDatabase, today: string): ProjectForecast[] {
  return db.projects
    .filter((p) => p.stage !== 'handoff' && daysPast(p.substantialCompletion, today) < 30)
    .map((p) => {
      const reasons: string[] = []
      let slip = 0

      // Milestones: at today's pace, when does each one in flight finish?
      for (const m of db.milestones.filter((x) => x.projectId === p.id && x.percentComplete < 100)) {
        if (m.start > today) {
          if (m.target < today) {
            const late = daysPast(m.target, today)
            slip = Math.max(slip, late)
            reasons.push(`${m.name} has not started, target was ${late} days ago`)
          }
          continue
        }
        const elapsed = Math.max(1, daysPast(m.start, today))
        const span = Math.max(1, daysPast(m.start, m.target))
        const expected = Math.min(100, (elapsed / span) * 100)
        if (m.percentComplete + 10 >= expected) continue
        const implied = Math.round((elapsed * 100) / Math.max(5, m.percentComplete))
        const late = Math.max(0, Math.min(CAP, implied - span))
        if (late > 0) {
          slip = Math.max(slip, late)
          reasons.push(`${m.name} is ${m.percentComplete}% done, about ${Math.round(expected)}% was planned by now`)
        }
      }

      // Issue burn down: at the last four weeks' close rate, when is the list clear?
      if (['install', 'commissioning', 'closeout'].includes(p.stage)) {
        const issues = db.issues.filter((i) => i.projectId === p.id)
        const open = issues.filter((i) => !isClosed(i.status)).length
        const closed28 = issues.filter((i) => isClosed(i.status) && i.closedDate && daysPast(i.closedDate, today) <= 28).length
        const perDay = closed28 / 28
        const daysToClear = perDay > 0 ? Math.ceil(open / perDay) : open > 0 ? CAP : 0
        const clearBy = shiftISO(today, daysToClear)
        const late = Math.min(CAP, Math.max(0, daysPast(p.substantialCompletion, clearBy)))
        if (late > 0) {
          slip = Math.max(slip, late)
          reasons.push(`${open} open issues at ${round1(perDay * 7)} closed a week clears around ${formatDate(clearBy, 'MMM d')}`)
        }
      }

      // Gear that lands after it was needed pushes install
      const pos = db.purchaseOrders.filter((po) => po.projectId === p.id)
      let gearLate = 0
      for (const s of db.shipments) {
        const po = pos.find((x) => x.id === s.poId)
        if (!po || isArrived(s.status)) continue
        const l = shipmentLateness(s, po.neededBy, today)
        if (l.late) gearLate = Math.max(gearLate, l.daysLate)
      }
      if (gearLate > 0 && p.installDate >= shiftISO(today, -14)) {
        slip = Math.max(slip, Math.min(CAP, gearLate))
        reasons.push(`Gear lands up to ${gearLate} days after it is needed`)
      }

      // Open high schedule risks add a week each, as a buffer
      const schedRisks = db.risks.filter(
        (r) => r.projectId === p.id && r.status !== 'Closed' && r.category === 'Schedule' && r.likelihood * r.impact >= 15,
      ).length
      if (schedRisks) {
        slip += 7 * schedRisks
        reasons.push(`${schedRisks} high schedule ${schedRisks === 1 ? 'risk' : 'risks'} in the register`)
      }

      slip = Math.min(CAP, slip)
      const level: SlipLevel = slip > 14 ? 'Likely to slip' : slip > 0 ? 'Watch' : 'On plan'
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        stage: p.stage,
        planned: p.substantialCompletion,
        forecast: shiftISO(p.substantialCompletion, slip),
        slipDays: slip,
        level,
        reasons,
      }
    })
    .sort((a, b) => b.slipDays - a.slipDays || a.code.localeCompare(b.code))
}

export async function getPortfolioForecast(): Promise<PortfolioForecast> {
  await latency()
  const db = read()
  const today = todayISO()
  return { ...forecastCapacity(db, today), projects: forecastProjects(db, today) }
}
