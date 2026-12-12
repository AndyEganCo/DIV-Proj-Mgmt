import { pinToday } from '@/lib/dates'
import { buildPortfolioStats, buildRiskRegister, createRisk, highOpenRisks, projectHealth, riskLevel, riskScore, signInAs, updateRisk } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('risk register', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('scores likelihood times impact and bands the level', () => {
    expect(riskScore({ likelihood: 4, impact: 4 })).toBe(16)
    expect(riskLevel(15)).toBe('High')
    expect(riskLevel(14)).toBe('Medium')
    expect(riskLevel(8)).toBe('Medium')
    expect(riskLevel(6)).toBe('Low')
  })

  it('seeds a register with one high risk on the hero project', () => {
    const reg = buildRiskRegister(read(), 'p-p-1042', TODAY)
    expect(reg.rows.length).toBeGreaterThan(2)
    expect(reg.totals.high).toBe(1)
    expect(reg.rows[0].level).toBe('High')
    const gridTotal = reg.grid.flat().reduce((a, b) => a + b, 0)
    expect(gridTotal).toBe(reg.totals.open)
  })

  it('open high risks turn health orange, three turn it red', () => {
    expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0, highRisks: 1 })).toEqual({ health: 'orange', reasons: ['1 high risk'] })
    expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0, highRisks: 3 }).health).toBe('red')
    expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0 }).health).toBe('green')
  })

  it('feeds the dashboard health reasons', () => {
    const row = buildPortfolioStats(read(), TODAY).projects.find((p) => p.code === 'HOWATLAN-0021142')!
    expect(row.healthReasons).toContain('1 high risk')
  })

  it('creates a risk, notifies the owner and audits edits', async () => {
    const r = await createRisk('p-p-1042', {
      title: 'Projector lift delivery',
      description: '',
      category: 'Supply chain',
      likelihood: 5,
      impact: 9,
      ownerId: 'u-wes-harlan',
      mitigation: 'Ask for a ship date',
      status: 'Open',
      dueDate: null,
    })
    expect(r.impact).toBe(5)
    expect(highOpenRisks(read(), 'p-p-1042')).toHaveLength(2)
    const note = read().notifications.find((n) => n.event === 'risk.assigned' && n.userId === 'u-wes-harlan')
    expect(note?.link).toContain(r.id)

    await updateRisk(r.id, { status: 'Closed', likelihood: 5 })
    const changes = read().activity.filter((a) => a.entity === 'risk' && a.entityId === r.id && a.action === 'updated')
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ field: 'status', oldValue: 'Open', newValue: 'Closed' })
    expect(highOpenRisks(read(), 'p-p-1042')).toHaveLength(1)
  })
})
