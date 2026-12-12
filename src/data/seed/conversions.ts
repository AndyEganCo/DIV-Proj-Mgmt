import { now, shiftISO, todayISO } from '@/lib/dates'
import { addConvertedProject, conversionNotice, conversionRecipients } from '../api/conversions'
import { notify } from '../api/notify'
import type { DemoDatabase } from '../types'
import { BROOKE, CONVERTED, SOFIA } from './d365'

/**
 * Sales handoff: projects D365 converted in the last few weeks. Fixed values
 * (no random calls) so this never shifts the rest of the seed. Run last.
 */
export function seedConversions(db: DemoDatabase) {
  const today = todayISO()
  const at = (daysAgo: number, hour: number, min = 20) => `${shiftISO(today, -daysAgo)}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00.000Z`
  const nowIso = now().toISOString()
  const check = (daysAgo: number, by: string, hour = 13) => ({ doneAt: at(daysAgo, hour, 5), doneById: by })

  const before = { n: new Set(db.notifications.map((x) => x.id)), ob: new Set(db.outbox.map((x) => x.id)) }
  for (const f of CONVERTED) {
    const { project, conversion } = addConvertedProject(db, f, at(f.daysAgo, f.hour))
    // A few hours later the sync job picks it up
    conversion.syncedAt = at(f.daysAgo, f.hour + 1, 0)
    if (f.code === 'P-1094') {
      conversion.kickoffDate = shiftISO(today, 6)
      conversion.checks.kickoff = check(2, project.pmId)
    }
    if (f.code === 'P-1095') {
      conversion.kickoffDate = shiftISO(today, -3)
      conversion.checks.kickoff = check(7, project.pmId)
      conversion.checks.bom = check(2, 'u-olivia-grant', 16)
    }
    const notice = conversionNotice(db, project, conversion)
    notify(db, { event: 'project.converted', recipientIds: conversionRecipients(db, project), actorId: 'system', projectId: project.id, at: conversion.syncedAt, ...notice })
    for (const n of db.notifications) if (n.projectId === project.id && f.daysAgo > 3) n.read = true
  }

  // Two older projects already in the hub came from D365 too
  const older: [string, number, string, number, typeof BROOKE, number][] = [
    ['P-1085', 17, 'OPP-25-0341', 1872400, SOFIA, 14],
    ['P-1063', 46, 'OPP-25-0288', 3480915.25, SOFIA, 11],
  ]
  for (const [code, daysAgo, opp, value, rep, hour] of older) {
    const project = db.projects.find((p) => (p.key ?? p.code) === code)
    if (!project) continue
    const pm = project.pmId
    const de = db.projectMembers.find((m) => m.projectId === project.id && m.role === 'de')?.userId ?? pm
    const kickoff = shiftISO(today, -daysAgo + 8)
    db.conversions.push({
      id: `cv-${code.toLowerCase()}`,
      projectId: project.id,
      opportunityNumber: opp,
      quoteNumber: `Q-25-${opp.slice(-4)} Rev 4`,
      convertedAt: at(daysAgo, hour),
      contractValue: value,
      salesRep: rep,
      syncedAt: at(daysAgo, hour + 1, 0),
      kickoffDate: kickoff,
      checks: {
        kickoff: check(daysAgo - 2, pm),
        bom: check(daysAgo - 9, de),
        toldVsSold: project.stage === 'handoff' ? null : check(daysAgo - 12, de),
      },
    })
  }

  // Stable ids, so two builds of the seed match
  let n = 0
  let m = 0
  for (const x of db.notifications) if (!before.n.has(x.id)) x.id = `n-conv-${++n}`
  for (const x of db.outbox) if (!before.ob.has(x.id)) x.id = `ob-conv-${++m}`

  // Keep timestamps in the past even early in the day
  for (const c of db.conversions) {
    if (c.syncedAt > nowIso) c.syncedAt = nowIso
  }
}
