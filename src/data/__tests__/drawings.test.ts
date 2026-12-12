import {
  addDesignCategory,
  addDesignDefault,
  addDrawingItem,
  answerDrawingItem,
  applyDrawingDefaults,
  checkProgress,
  deleteDesignCategory,
  getProjectDrawings,
  issueTitleForPrompt,
  listDesignDefaults,
  missingDefaults,
  moveDesignDefault,
  nextDrawingPhase,
  phaseForRevision,
  promptProgress,
  raiseFromPrompt,
  removeDrawingItem,
  setDesignDefaultHidden,
  setDrawingPhase,
  signInAs,
} from '../api'
import { DEFAULT_CHECKS, DEFAULT_PROMPTS } from '../seed/drawings'
import { read, resetDemo, write } from '../store'
import { DRAWING_PHASES, type DesignDefault } from '../types'

const P1063 = 'p-p-1063' // engineering stage: drawings in CAD review
const P1042 = 'p-p-1042' // install stage: drawings at IFC

beforeEach(async () => {
  resetDemo()
  await signInAs('u-jordan-pike')
})

describe('pure rules', () => {
  it('counts done and N/A as complete on the checklist', () => {
    expect(checkProgress([{ answer: 'yes' }, { answer: 'na' }, { answer: null }])).toEqual({ total: 3, done: 1, na: 1, open: 1, percent: 66 })
    expect(checkProgress([]).percent).toBe(0)
  })

  it('counts prompt answers and flags a no with nothing raised', () => {
    const p = promptProgress([
      { answer: 'yes', issueId: null },
      { answer: 'no', issueId: null },
      { answer: 'no', issueId: 'i-1' },
      { answer: null, issueId: null },
    ])
    expect(p).toMatchObject({ yes: 1, no: 2, open: 1, noWithoutIssue: 1, percent: 75 })
  })

  it('walks the phases in order and maps revisions to phases', () => {
    expect(nextDrawingPhase('received')).toBe('in_progress')
    expect(nextDrawingPhase('as_built')).toBeNull()
    expect(phaseForRevision('IFC')).toBe('ifc')
    expect(phaseForRevision('For Review')).toBe('review')
    expect(phaseForRevision('Draft')).toBeNull()
  })

  it('offers only visible defaults the project does not have, removed lines count as had', () => {
    const d = (id: string, hidden = false) => ({ id, hidden }) as DesignDefault
    expect(missingDefaults([d('a'), d('b'), d('c', true)], [{ defaultId: 'a' }, { defaultId: null }]).map((x) => x.id)).toEqual(['b'])
  })

  it('titles an RFI from the note when it is short', () => {
    expect(issueTitleForPrompt({ text: 'Courtesy power at each rack', note: 'EC has no circuit. Ask GC.' }, true)).toBe('RFI: EC has no circuit')
    expect(issueTitleForPrompt({ text: 'Courtesy power at each rack', note: '' }, false)).toBe('Courtesy power at each rack: not covered in the drawings')
  })
})

describe('seed', () => {
  it('copies every default to every project, phased by project stage', async () => {
    const db = read()
    const total = DRAWING_PHASES.reduce((n, p) => n + DEFAULT_CHECKS[p].length, 0) + DEFAULT_PROMPTS.length
    expect(db.designDefaults).toHaveLength(total)
    const seeded = db.projects.filter((p) => db.drawingStatus.some((s) => s.projectId === p.id))
    expect(seeded.length).toBeGreaterThanOrEqual(6)
    seeded.forEach((p) => expect(db.drawingItems.filter((i) => i.projectId === p.id)).toHaveLength(total))
    // Projects just converted from D365 start empty, so the DE starts them from the defaults
    const fresh = db.projects.find((p) => !seeded.includes(p))
    if (fresh) expect((await getProjectDrawings(fresh.id))!.started).toBe(false)
    const eng = await getProjectDrawings(P1063)
    expect(eng!.phase).toBe('cad_review')
    expect(eng!.byPhase.received.open).toBe(0)
    expect(eng!.byPhase.ifc.done).toBe(0)
    expect(eng!.promptProgress.noWithoutIssue).toBe(2)
    expect(eng!.newDefaults).toBe(0)
  })

  it('links checked lines and phases to the drawing set revisions in Documents', async () => {
    const d = (await getProjectDrawings(P1042))!
    expect(d.phase).toBe('ifc')
    expect(d.drawingSet?.currentLabel).toBe('IFC Rev 2')
    expect(d.drawingSet?.revisions.map((r) => r.phase)).toEqual(['review', 'ifc', 'ifc'])
    expect(d.drawingSet?.revisions[2].link).toBe('/projects/p-p-1042/documents/d-p-1042-dwg?rev=d-p-1042-dwg-2')
    expect(d.checks.find((c) => c.phase === 'ifc' && c.answer)?.revisionLabel).toBe('IFC Rev 2')
  })
})

describe('project drawings', () => {
  it('answers a line, stamping who and the current set revision, and audits it', async () => {
    const line = read().drawingItems.find((i) => i.projectId === P1042 && i.phase === 'as_built')!
    await answerDrawingItem(line.id, 'yes')
    const after = read().drawingItems.find((i) => i.id === line.id)!
    expect(after).toMatchObject({ answer: 'yes', answeredById: 'u-jordan-pike', revisionId: 'd-p-1042-dwg-2' })
    expect(read().activity.some((a) => a.entity === 'drawings' && a.entityId === line.id && a.newValue === 'yes')).toBe(true)
    await answerDrawingItem(line.id, null)
    expect(read().drawingItems.find((i) => i.id === line.id)).toMatchObject({ answer: null, answeredById: null, revisionId: null })
  })

  it('refuses a no on a checklist line', async () => {
    const line = read().drawingItems.find((i) => i.projectId === P1042 && i.kind === 'check')!
    await expect(answerDrawingItem(line.id, 'no')).rejects.toThrow('done or N/A')
  })

  it('turns a no into a draft RFI for the PM, on the current drawing set, linked both ways', async () => {
    const line = read().drawingItems.find((i) => i.projectId === P1063 && i.answer === 'no')!
    const r = await raiseFromPrompt(line.id, 'rfi')
    const rfiId = read().drawingItems.find((i) => i.id === line.id)!.rfiId!
    const rfi = read().rfis.find((x) => x.id === rfiId)!
    expect(rfi).toMatchObject({ status: 'Draft', revisionId: 'd-p-1063-dwg-2', assignedTo: { kind: 'user', id: read().projects.find((p) => p.id === P1063)!.pmId } })
    expect(rfi.question).toContain(line.note)
    expect(r.link).toBe(`/projects/${P1063}/rfis/${rfi.id}`)
    await expect(raiseFromPrompt(line.id, 'issue')).rejects.toThrow('Already raised')
    const d = (await getProjectDrawings(P1063))!
    expect(d.prompts.find((p) => p.id === line.id)!.raised).toEqual({ label: `${r.label} draft`, link: r.link })
    expect(d.promptProgress.noWithoutIssue).toBe(1)
  })

  it('turns a no into an issue for the DE', async () => {
    const line = read().drawingItems.find((i) => i.projectId === P1063 && i.answer === 'no')!
    const r = await raiseFromPrompt(line.id, 'issue')
    const issue = read().issues.find((i) => i.id === read().drawingItems.find((x) => x.id === line.id)!.issueId)!
    expect(issue.tags).toEqual(['drawings'])
    expect(issue.documentRevisionId).toBe('d-p-1063-dwg-2')
    expect(r.label).toMatch(/^Issue T-\d{4}$/)
  })

  it('only raises from a no', async () => {
    const line = read().drawingItems.find((i) => i.projectId === P1063 && i.kind === 'prompt' && i.answer === 'yes')!
    await expect(raiseFromPrompt(line.id, 'issue')).rejects.toThrow('Only a "no"')
  })

  it('adds and removes project lines without touching the defaults', async () => {
    const cat = read().designCategories.find((c) => c.kind === 'prompt')!
    const before = read().designDefaults.length
    const item = await addDrawingItem(P1063, { kind: 'prompt', categoryId: cat.id, phase: null, text: 'Baptistry mic' })
    expect(item.defaultId).toBeNull()
    expect(read().designDefaults).toHaveLength(before)
    const seeded = read().drawingItems.find((i) => i.projectId === P1063 && i.defaultId)!
    await removeDrawingItem(seeded.id)
    const d = (await getProjectDrawings(P1063))!
    expect(d.prompts.some((p) => p.text === 'Baptistry mic')).toBe(true)
    expect([...d.checks, ...d.prompts].some((p) => p.id === seeded.id)).toBe(false)
    expect(d.newDefaults).toBe(0)
  })

  it('moves the phase and tells the PM', async () => {
    await setDrawingPhase(P1063, 'review')
    expect((await getProjectDrawings(P1063))!.phase).toBe('review')
    const { pmId: pm, code } = read().projects.find((p) => p.id === P1063)!
    const n = read().notifications.filter((x) => x.event === 'drawings.phase')
    expect(n.find((x) => x.userId === pm)).toMatchObject({ link: '/projects/p-p-1063/drawings', title: `${code} drawings moved to Review` })
    expect(n.some((x) => x.userId === 'u-jordan-pike')).toBe(false)
  })
})

describe('admin defaults', () => {
  beforeEach(async () => {
    await signInAs('u-andy-egan')
  })

  it('only admins change defaults', async () => {
    await signInAs('u-jordan-pike')
    await expect(addDesignCategory('prompt', 'Acoustics')).rejects.toThrow('Only admins')
  })

  it('adds a default that projects are offered, and hidden ones are not', async () => {
    const cat = await addDesignCategory('prompt', 'Acoustics')
    const d = await addDesignDefault({ kind: 'prompt', categoryId: cat.id, phase: null, text: 'Acoustic treatment behind the stage' })
    expect((await getProjectDrawings(P1042))!.newDefaults).toBe(1)
    await setDesignDefaultHidden(d.id, true)
    expect((await getProjectDrawings(P1042))!.newDefaults).toBe(0)
    await setDesignDefaultHidden(d.id, false)
    expect(await applyDrawingDefaults(P1042)).toBe(1)
    const after = (await getProjectDrawings(P1042))!
    expect(after.newDefaults).toBe(0)
    expect(after.prompts.find((p) => p.defaultId === d.id)?.categoryName).toBe('Acoustics')
  })

  it('needs a phase for a checklist default and a matching category', async () => {
    const check = read().designCategories.find((c) => c.kind === 'check')!
    const prompt = read().designCategories.find((c) => c.kind === 'prompt')!
    await expect(addDesignDefault({ kind: 'check', categoryId: check.id, phase: null, text: 'X' })).rejects.toThrow('Pick a phase')
    await expect(addDesignDefault({ kind: 'check', categoryId: prompt.id, phase: 'ifc', text: 'X' })).rejects.toThrow('Pick a category')
  })

  it('reorders within a category and phase, and counts projects using each default', async () => {
    const { defaults } = await listDesignDefaults('prompt')
    expect(defaults[0].projects).toBe(read().drawingStatus.length)
    const [a, b] = defaults
    await moveDesignDefault(b.id, 'up')
    const after = (await listDesignDefaults('prompt')).defaults
    expect(after[0].id).toBe(b.id)
    expect(after[1].id).toBe(a.id)
  })

  it('deletes only an empty category', async () => {
    const used = read().designCategories.find((c) => c.kind === 'prompt')!
    await expect(deleteDesignCategory(used.id)).rejects.toThrow('Move or remove')
    const empty = await addDesignCategory('check', 'Lighting plots')
    await deleteDesignCategory(empty.id)
    expect(read().designCategories.some((c) => c.id === empty.id)).toBe(false)
  })
})

describe('new projects', () => {
  it('starts the drawings from defaults on a project that has none', async () => {
    const pid = read().projects[0].id
    // Simulate a newly converted project
    write((db) => {
      db.drawingItems = db.drawingItems.filter((i) => i.projectId !== pid)
      db.drawingStatus = db.drawingStatus.filter((s) => s.projectId !== pid)
    })
    expect((await getProjectDrawings(pid))!.started).toBe(false)
    const n = await applyDrawingDefaults(pid)
    expect(n).toBe(read().designDefaults.length)
    const d = (await getProjectDrawings(pid))!
    expect(d).toMatchObject({ started: true, phase: 'received' })
    expect(d.checkProgress.percent).toBe(0)
  })
})
