import { shiftISO } from '@/lib/dates'
import { signedChangeOrders } from '../api/budget'
import { weekStartOf } from '../api/scheduling'
import { projectActuals } from '../api/timesheets'
import type { DemoDatabase, ISODate, ProjectBudget, ProjectStage, TimeCategory } from '../types'

/**
 * Sold budgets for each project, as estimating hands them over: labor hours by
 * work type, equipment cost (close to the D365 IR), other direct costs. Hours
 * from before timesheets moved to the hub come from D365 and follow the stage.
 * Story: Grace Fellowship (P-1042) is running long on site and its IR grew, so
 * forecast margin sits a few points under plan. Fixed values only.
 * Runs after timesheets and the D365 records.
 */

export const LABOR_COST_RATE = 95

/** Share of sold labor hours by work type */
const SPLIT: Partial<Record<TimeCategory, number>> = {
  'CD DI': 0.04,
  'FP DI': 0.06,
  'CD IFC': 0.05,
  'FP IFC': 0.08,
  'BOM Review': 0.02,
  'Change Order': 0.01,
  Redlines: 0.02,
  'As Built': 0.03,
  'ETC Updates': 0.01,
  'Site Visit': 0.03,
  'On Site': 0.34,
  Commissioning: 0.1,
  'Punch List': 0.03,
  Programming: 0.08,
  Training: 0.02,
  'Project management': 0.08,
}

type Group = 'design' | 'docs' | 'field' | 'closeout' | 'programming' | 'pm'
const GROUP: Partial<Record<TimeCategory, Group>> = {
  'CD DI': 'design',
  'FP DI': 'design',
  'CD IFC': 'design',
  'FP IFC': 'design',
  'BOM Review': 'design',
  'Change Order': 'docs',
  Redlines: 'docs',
  'As Built': 'docs',
  'ETC Updates': 'docs',
  'Site Visit': 'field',
  'On Site': 'field',
  Travel: 'field',
  Commissioning: 'closeout',
  'Punch List': 'closeout',
  Training: 'closeout',
  Programming: 'programming',
  'Project management': 'pm',
}

/** How far through each kind of work a project is at each stage */
const DONE: Record<ProjectStage, Record<Group, number>> = {
  handoff: { design: 0, docs: 0, field: 0, closeout: 0, programming: 0, pm: 0.05 },
  engineering: { design: 0.55, docs: 0.1, field: 0.02, closeout: 0, programming: 0.1, pm: 0.3 },
  procurement: { design: 0.95, docs: 0.2, field: 0.05, closeout: 0, programming: 0.4, pm: 0.45 },
  install: { design: 1, docs: 0.45, field: 0.62, closeout: 0.05, programming: 0.8, pm: 0.65 },
  commissioning: { design: 1, docs: 0.7, field: 0.97, closeout: 0.55, programming: 1, pm: 0.85 },
  closeout: { design: 1, docs: 0.95, field: 1, closeout: 0.95, programming: 1, pm: 0.97 },
}

/** Where a project runs hot or cold against its budget, by kind of work */
const STORY: Record<string, Partial<Record<Group, number>>> = {
  'P-1042': { field: 1.18, design: 1.06 },
  'P-1057': { closeout: 1.15, field: 1.03 },
  'P-1063': { design: 0.94 },
  'P-1071': { design: 1.02 },
  'P-1078': { field: 0.95, programming: 1.1 },
}

/** Sold equipment cost against today's IR cost. Under 1 means the IR has grown past what was sold. */
const EQUIPMENT_SOLD: Record<string, number> = {
  'P-1042': 0.955,
  'P-1057': 1.01,
  'P-1063': 1.0,
  'P-1071': 1.03,
  'P-1078': 0.99,
}

const TARGET_MARGIN = 0.28

const round5 = (n: number) => Math.round(n / 5) * 5

export function seedBudgets(db: DemoDatabase, today: ISODate) {
  const priorAsOf = shiftISO(weekStartOf(today), -7 * 6 - 1)
  db.projects.forEach((project) => {
    const contract = project.contractValue ?? 0
    if (!contract) return
    const irEquipment = db.itemRequirements
      .filter((l) => l.projectId === project.id && !l.ofe && !(l.crmSystem ?? '').startsWith('CO-'))
      .reduce((s, l) => s + l.extCost, 0)
    const equipmentCost = Math.round(irEquipment * (EQUIPMENT_SOLD[project.code] ?? 1))
    const otherCost = Math.round(contract * 0.05)
    const laborBudgetCost = Math.max(contract * 0.16, contract * (1 - TARGET_MARGIN) - equipmentCost - otherCost)
    const totalHours = laborBudgetCost / LABOR_COST_RATE
    const laborHours: Partial<Record<TimeCategory, number>> = {}
    for (const [cat, share] of Object.entries(SPLIT) as [TimeCategory, number][]) laborHours[cat] = round5(totalHours * share)

    const changeOrderLabor = signedChangeOrders(db, project.id).map((co) => ({
      documentId: co.documentId,
      hours: { 'On Site': round5((co.value * 0.16) / LABOR_COST_RATE) || 4, 'FP IFC': round5((co.value * 0.04) / LABOR_COST_RATE) || 2 } as Partial<Record<TimeCategory, number>>,
    }))

    // Hours before timesheets: where the stage says the project should be, less what timesheets already hold
    const fromSheets = projectActuals(db.timesheets, project.id).byCategory
    const priorHours: Partial<Record<TimeCategory, number>> = {}
    const done = DONE[project.stage]
    const story = STORY[project.code] ?? {}
    for (const cat of Object.keys(GROUP) as TimeCategory[]) {
      const group = GROUP[cat]!
      const budget = (laborHours[cat] ?? 0) + changeOrderLabor.reduce((s, c) => s + (c.hours[cat] ?? 0), 0)
      const target = cat === 'Travel' ? (laborHours['On Site'] ?? 0) * 0.06 * done.field : budget * done[group] * (story[group] ?? 1)
      const prior = Math.round(target - (fromSheets[cat] ?? 0))
      if (prior > 0) priorHours[cat] = prior
    }

    const budget: ProjectBudget = {
      projectId: project.id,
      laborCostRate: LABOR_COST_RATE,
      laborHours,
      equipmentCost,
      otherCost,
      priorHours,
      priorHoursAsOf: priorAsOf,
      changeOrderLabor,
    }
    db.projectBudgets.push(budget)
  })
}
