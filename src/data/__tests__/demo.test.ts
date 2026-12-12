import { buildSeed } from '../seed'
import { seedDemoStory } from '../seed/story'
import {
  buildDemoStory,
  findIssuesOnSupersededDrawings,
  findLateShipments,
  findOverbookedNextSprint,
  getDemoStory,
  getRoadmap,
  nextSprint,
  ROADMAP,
  STORY_PROJECT_ID,
  summarizeRoadmap,
} from '../api'
import type { RouteObject } from 'react-router'
import { routes } from '@/app/router'
import { todayISO } from '@/lib/dates'
import { resetDemo, write } from '../store'

describe('roadmap', () => {
  it('has the five phases in order', () => {
    expect(ROADMAP.map((p) => p.number)).toEqual([1, 2, 3, 4, 5])
    expect(ROADMAP.map((p) => p.name)).toEqual(['Issue tracker', 'People and field', 'Project hub', 'Full lifecycle', 'AI help'])
  })

  it('counts items by status', () => {
    expect(
      summarizeRoadmap([
        { number: 1, name: 'x', summary: '', items: [{ label: 'a', status: 'live' }, { label: 'b', status: 'live' }, { label: 'c', status: 'it' }] },
        { number: 2, name: 'y', summary: '', items: [{ label: 'd', status: 'planned' }] },
      ]),
    ).toEqual({ live: 2, it: 1, planned: 1 })
  })

  it('links every live item to a screen that exists', async () => {
    const { phases, summary } = await getRoadmap()
    const paths: string[] = []
    const walk = (list: RouteObject[], base: string) =>
      list.forEach((r) => {
        const full = r.path ? `${base.replace(/\/$/, '')}/${r.path}` : base
        if (r.path && r.path !== '*') paths.push(full)
        if (r.index) paths.push(base || '/')
        if (r.children) walk(r.children, full)
      })
    walk(routes, '')
    const matches = (to: string) => paths.some((p) => new RegExp(`^${p.replace(/:[^/]+/g, '[^/]+')}$`).test(to))
    for (const item of phases.flatMap((p) => p.items)) {
      if (item.status !== 'live') expect(item.to).toBeUndefined()
      if (item.to) expect(matches(item.to.split('?')[0]), item.label).toBe(true)
    }
    expect(summary.live).toBeGreaterThan(summary.it + summary.planned)
  })
})

describe('demo story', () => {
  beforeEach(() => resetDemo())

  it('seeds all three moments on Grace Fellowship', async () => {
    const story = await getDemoStory()
    expect(story.map((b) => b.key)).toEqual(['late-shipment', 'overbooked', 'superseded-drawing'])
    expect(story.every((b) => b.active)).toBe(true)
    expect(story[0].detail).toMatch(/Grace Fellowship/)
    expect(story[1].detail).toMatch(/Jordan Pike is booked at \d+% in sprint \d+/)
    expect(story[2].detail).toMatch(/IFC Rev 1, which has been replaced/)
    expect(story[2].to).toMatch(new RegExp(`^/projects/${STORY_PROJECT_ID}/issues/`))
  })

  it('finds the next sprint after today', () => {
    const db = buildSeed()
    const s = nextSprint(db)!
    expect(s.start > todayISO()).toBe(true)
    expect(db.sprints.filter((x) => x.start > todayISO() && x.start < s.start)).toHaveLength(0)
  })

  it('stops calling the shipment late once it is received', () => {
    write((db) => {
      findLateShipments(db).forEach(({ shipment }) => {
        shipment.status = 'Received'
        shipment.deliveredDate = todayISO()
      })
    })
    return getDemoStory().then((story) => {
      expect(story[0]).toMatchObject({ active: false, detail: 'Every Grace Fellowship Worship Center shipment is on time now.' })
    })
  })

  it('drops the drawing moment once the issue is closed', () => {
    const db = buildSeed()
    findIssuesOnSupersededDrawings(db).forEach(({ issue }) => (issue.status = 'Complete'))
    expect(buildDemoStory(db)[2].active).toBe(false)
  })

  it('ignores issues on the current drawing revision', () => {
    const db = buildSeed()
    findIssuesOnSupersededDrawings(db).forEach(({ issue }) => (issue.documentRevisionId = 'd-p-1042-dwg-2'))
    expect(findIssuesOnSupersededDrawings(db)).toHaveLength(0)
  })

  it('repairs a seed that lost its story, without touching one that has it', () => {
    const db = buildSeed()
    // Break all three
    findLateShipments(db).forEach(({ shipment }) => (shipment.status = 'Received'))
    db.issues.forEach((i) => (i.documentRevisionId = null))
    db.assignments = db.assignments.filter((a) => a.userId !== 'u-jordan-pike')
    expect(buildDemoStory(db).filter((b) => b.key !== 'overbooked').every((b) => !b.active)).toBe(true)

    seedDemoStory(db)
    expect(findLateShipments(db).length).toBeGreaterThan(0)
    expect(findOverbookedNextSprint(db).people.some((p) => p.user.id === 'u-jordan-pike')).toBe(true)
    expect(findIssuesOnSupersededDrawings(db)).toHaveLength(1)

    const before = JSON.stringify(db)
    seedDemoStory(db)
    expect(JSON.stringify(db)).toBe(before)
  })
})
