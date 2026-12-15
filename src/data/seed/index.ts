import { addDays, parseISO, startOfWeek } from 'date-fns'
import { daysPast, isoDate, now, shiftISO, todayISO } from '@/lib/dates'
import type {
  BomLine,
  DemoDatabase,
  DocumentRevision,
  Issue,
  IssueStatus,
  PoLine,
  ProjectRole,
  Shipment,
  User,
} from '../types'
import {
  ACTIVITY_AREAS,
  CARRIERS,
  CONTACTS,
  GEAR,
  ISSUE_TEMPLATES,
  PEOPLE,
  PROJECTS,
  REASONS,
  SYSTEMS,
  VENDORS,
} from './fixtures'
import { buildSprintSummaries } from '../api/capacity'
import { weekStartOf } from '../api/scheduling'
import { linkSeedChangeOrders, seedChangeOrders } from './changeOrders'
import { seedChecklists } from './checklists'
import { seedDrawings } from './drawings'
import { seedConversions } from './conversions'
import { seedNotifications } from './notifications'
import { seedFeatureRequests } from './featureRequests'
import { seedPortal } from './portal'
import { seedPunch } from './punch'
import { seedDemoStory } from './story'
import { seedProjectStatus } from './statusReports'
import { seedGeneratedDocuments } from './docgen'
import { seedSiteLogs } from './siteLogs'
import { seedRfisAndSubmittals } from './rfis'
import { seedD365Records } from './d365Record'
import { seedRisks } from './risks'
import { seedMinutes } from './minutes'
import { seedRacks } from './racks'
import { seedExpenses } from './expenses'
import { seedClientUpdates } from './clientUpdates'
import { seedClosedOutProject, seedService } from './service'
import { seedLessons } from './lessons'
import { seedCloseout } from './closeout'
import { seedPortalHub } from './portalHub'
import { createRandom, type Random } from './random'
import { seedSchedule } from './schedule'
import { DEFAULT_VIEW_SCOPES } from '../api/viewScope'
import { seedTimesheets } from './timesheets'
import { seedBudgets } from './budgets'

export const DB_VERSION = 35

// Brand blues and two quiet neutrals. Status colors (red, orange, capri, plum) stay out of decoration.
const AVATAR_COLORS = ['#141A55', '#0762C8', '#0046D0', '#3F7C99', '#5B4BD6', '#1F3A8A', '#4A5578']

/**
 * Draws the same random numbers the old people board seed drew, in the same
 * order, so everything seeded after the schedule (documents, POs, shipments,
 * emails) stays exactly as it was. The schedule itself uses its own stream.
 */
function keepRandomStream(r: Random, engineers: number, today: string) {
  const first = startOfWeek(addDays(parseISO(today), -84), { weekStartsOn: 1 })
  const sprints = Array.from({ length: 26 }, (_, s) => {
    const start = isoDate(addDays(first, s * 14))
    return { start, end: isoDate(addDays(first, s * 14 + 11)) }
  })
  for (let i = 0; i < engineers; i++) {
    if (r.chance(0.5)) {
      r.int(-30, 90)
      r.int(0, 4)
    }
  }
  for (let i = 0; i < engineers; i++) {
    let cursor = 0
    while (cursor < sprints.length) {
      if (r.chance(0.12)) {
        cursor += 1
        continue
      }
      const len = r.int(1, 3)
      const a = sprints[cursor]
      const b = sprints[Math.min(sprints.length - 1, cursor + len - 1)]
      r.next() // project
      r.next() // work type
      r.chance(0.8)
      if (!(b.end < today) && a.start <= today) r.int(10, 80)
      r.chance(0.2)
      if (r.chance(0.1)) r.next()
      cursor += len
    }
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

/** Every table, empty. Both the demo seed and the beta start from it. */
export function emptyDatabase(): DemoDatabase {
  return {
  version: DB_VERSION,
  organizations: [{ id: 'org-div', name: 'Diversified', kind: 'diversified' }],
  users: [],
  contacts: [],
  projects: [],
  projectDirectory: [],
  projectMembers: [],
  locations: [],
  lookups: [],
  issues: [],
  issuePeople: [],
  comments: [],
  activity: [],
  attachments: [],
  deletedIssues: [],
  notifications: [],
  featureRequests: [],
  featureVotes: [],
  featureComments: [],
  outbox: [],
  notificationPrefs: [],
  sprints: [],
  teams: [],
  viewScopes: DEFAULT_VIEW_SCOPES.map((r) => ({ ...r })),
  assignments: [],
  assignmentRequests: [],
  moveRequests: [],
  timeOff: [],
  documents: [],
  revisions: [],
  transmittals: [],
  purchaseOrders: [],
  poLines: [],
  shipments: [],
  inboundEmails: [],
  imports: [],
  checklistTemplates: [],
  checklists: [],
  jobRuns: [],
  clientApprovals: [],
  calendarFeeds: [],
  conversions: [],
  milestones: [],
  billingLines: [],
  statusReports: [],
  generatedDocuments: [],
  scheduleTasks: [],
  siteLogs: [],
  rfis: [],
  submittals: [],
  workflowMessages: [],
  d365Projects: [],
  itemRequirements: [],
  risks: [],
  minutes: [],
  racks: [],
  expenses: [],
  clientUpdates: [],
  warranties: [],
  serviceHandoffs: [],
  serviceTickets: [],
  lessons: [],
  projectTemplates: [],
  issuePins: [],
  timesheets: [],
  designCategories: [],
  designDefaults: [],
  drawingItems: [],
  drawingStatus: [],
  changeOrders: [],
  projectBudgets: [],
  closeouts: [],
  portalInvites: [],
  portalMessages: [],
  portalResources: [],
  portalSignInCodes: [],
}
}

/** The beta's owner and only admin until real sign in adds people. */
export const BETA_OWNER_ID = 'u-andy-egan'

/**
 * The beta starts with no demo data: no sample projects, people, issues or history.
 * It keeps only what the app needs to work: Diversified as the org, the owner as admin,
 * and the company wide pick lists (activity area, system, reason) from the Div issue tracker.
 */
export function buildBetaSeed(): DemoDatabase {
  const db = emptyDatabase()
  db.users.push({
    id: BETA_OWNER_ID,
    name: 'Andy Egan',
    email: '',
    title: 'Product Owner',
    region: 'Faith & Performance',
    orgId: 'org-div',
    appRole: 'admin',
    holidaySet: 'US',
    skills: [],
    avatarColor: AVATAR_COLORS[0],
  })
  const addLookups = (list: 'activityArea' | 'system' | 'reason', values: string[]) =>
    values.forEach((value, i) => db.lookups.push({ id: `lk-${list}-${i}`, list, value, sortOrder: i, projectId: null }))
  addLookups('activityArea', ACTIVITY_AREAS)
  addLookups('system', SYSTEMS)
  addLookups('reason', REASONS)
  return db
}

/**
 * Builds the full demo database. Dates are relative to today so the demo always
 * looks current. Deterministic: the same day always produces the same data.
 */
export function buildSeed(): DemoDatabase {
  const r = createRandom()
  const today = todayISO()
  const iso = (offset: number) => shiftISO(today, offset)
  const ts = (offset: number, hour = 10) => `${iso(offset)}T${String(hour).padStart(2, '0')}:${String(r.int(0, 59)).padStart(2, '0')}:00.000Z`

  const db = emptyDatabase()

  // ---------- Users ----------
  PEOPLE.forEach((p, i) => {
    const [first, last] = p.name.toLowerCase().split(' ')
    db.users.push({
      id: `u-${slug(p.name)}`,
      name: p.name,
      email: `${first}.${last}@onediversified.example`,
      title: p.title,
      region: p.region,
      orgId: 'org-div',
      appRole: p.admin ? 'admin' : 'member',
      holidaySet: p.region === 'GCC India' ? 'IN' : 'US',
      skills: p.skills,
      avatarColor: AVATAR_COLORS[i % AVATAR_COLORS.length],
    })
  })
  const userByName = (name: string) => db.users.find((u) => u.name === name)!
  const byRole = (role: (typeof PEOPLE)[number]['role']) =>
    PEOPLE.filter((p) => p.role === role).map((p) => userByName(p.name))
  const des = byRole('de')
  const programmers = byRole('programmer')
  const leads = byRole('lead')
  const installers = byRole('installer')

  CONTACTS.forEach((c) => db.contacts.push({ id: `c-${slug(c.name)}`, ...c }))

  // ---------- Lookups ----------
  const addLookups = (list: 'activityArea' | 'system' | 'reason', values: string[]) =>
    values.forEach((value, i) => db.lookups.push({ id: `lk-${list}-${i}`, list, value, sortOrder: i, projectId: null }))
  addLookups('activityArea', ACTIVITY_AREAS)
  addLookups('system', SYSTEMS)
  addLookups('reason', REASONS)

  // ---------- Projects ----------
  PROJECTS.forEach((pf, pi) => {
    let clientOrg = db.organizations.find((o) => o.name === pf.client)
    if (!clientOrg) {
      clientOrg = { id: `org-${slug(pf.client)}`, name: pf.client, kind: 'client' }
      db.organizations.push(clientOrg)
    }
    const pm = userByName(pf.pm)
    const projectId = `p-${pf.code.toLowerCase()}`
    db.projects.push({
      id: projectId,
      number: pf.number,
      code: pf.code,
      name: pf.name,
      clientOrgId: clientOrg.id,
      siteAddress: pf.site,
      region: pf.region,
      stage: pf.stage,
      startDate: iso(pf.startOffset),
      installDate: iso(pf.installOffset),
      substantialCompletion: iso(pf.completionOffset),
      pmId: pm.id,
      // Each project has its own DPC site; the numbered folders live in its Project library
      sharePointUrl: `https://diversified.sharepoint.example/sites/${pf.number}/Project`,
      color: pf.color,
    })

    // Team
    const regionDes = des.filter((d) => d.region === pf.region || d.region === 'GCC India')
    const team: [User, ProjectRole][] = [
      [pm, 'pm'],
      ...r.sample(regionDes, 3).map((u) => [u, 'de'] as [User, ProjectRole]),
      [r.pick(programmers), 'programmer'],
      [leads[pi % leads.length], 'lead'],
      [installers[pi % installers.length], 'installer'],
      [userByName('Andy Egan'), 'viewer'],
      [userByName('Dana Whitfield'), 'viewer'],
    ]
    team.forEach(([u, role]) => {
      if (!db.projectMembers.some((m) => m.projectId === projectId && m.userId === u.id))
        db.projectMembers.push({ projectId, userId: u.id, role })
    })

    // Locations
    pf.buildings.forEach((b) =>
      b.rooms.forEach((room, ri) =>
        db.locations.push({ id: `loc-${pf.code.toLowerCase()}-${slug(b.building)}-${ri}`, projectId, building: b.building, floor: ri < 2 ? '1' : '2', room }),
      ),
    )
  })

  // ---------- Issues ----------
  const statusWeights: [IssueStatus, number][] = [
    ['Not Started', 0.2],
    ['In Progress', 0.3],
    ['Waiting on Info', 0.12],
    ['On Hold', 0.05],
    ['Complete', 0.28],
    ['Cancelled', 0.05],
  ]
  const pickStatus = () => {
    let x = r.next()
    for (const [s, w] of statusWeights) {
      if ((x -= w) <= 0) return s
    }
    return 'In Progress' as IssueStatus
  }

  db.projects.forEach((project, pi) => {
    const members = db.projectMembers.filter((m) => m.projectId === project.id)
    const workers = members.filter((m) => m.role !== 'viewer').map((m) => m.userId)
    const locs = db.locations.filter((l) => l.projectId === project.id)
    const count = project.stage === 'handoff' ? 6 : r.int(16, 24)
    const templates = r.sample(ISSUE_TEMPLATES, count)
    const contactPool = db.contacts.filter((c) => {
      const org = db.organizations.find((o) => o.id === project.clientOrgId)
      return c.company === org?.name || c.company === 'BrightBuild Construction'
    })

    templates.forEach(([title, aa, sys, reason, nextStep], i) => {
      const seq = i + 1
      const createdOffset = -r.int(2, Math.min(90, Math.abs(PROJECTS[pi].startOffset)))
      const status = pickStatus()
      const closed = status === 'Complete' || status === 'Cancelled'
      // Open items are mostly due ahead, with about one in four past due
      const dueOffset = closed ? createdOffset + r.int(5, 30) : r.chance(0.25) ? -r.int(1, 14) : r.int(1, 28)
      const priority = r.pick(['Critical', 'High', 'High', 'Medium', 'Medium', 'Medium', 'Low'] as const)
      const assignee = r.pick(workers)
      const creator = r.pick(workers)
      const id = `i-${project.code.toLowerCase()}-${seq}`
      const issue: Issue = {
        id,
        projectId: project.id,
        seq,
        title,
        description: `${title}. Found during ${project.stage} on ${project.name}. See photos and notes below.`,
        activityArea: ACTIVITY_AREAS[aa],
        system: SYSTEMS[sys],
        reason: REASONS[reason],
        locationId: locs.length ? r.pick(locs).id : null,
        priority,
        status,
        startDate: iso(createdOffset),
        dueDate: iso(dueOffset),
        closedDate: closed ? iso(Math.min(-1, dueOffset + r.int(-4, 6))) : null,
        nextStep: closed ? '' : nextStep,
        ownerPmId: project.pmId,
        assigneeId: assignee,
        meetingAgenda: !closed && r.chance(0.4),
        clientVisible: r.chance(0.3),
        tags: r.chance(0.3) ? ['blocking commissioning'] : [],
        documentRevisionId: null,
        blockedByIssueIds: [],
        createdAt: ts(createdOffset, 9),
        createdById: creator,
        updatedAt: ts(Math.min(0, createdOffset + r.int(1, 20)), 15),
        updatedById: assignee,
      }
      db.issues.push(issue)

      db.issuePeople.push({ issueId: id, personId: project.pmId, personKind: 'user', role: 'informComplete' })
      if (r.chance(0.6)) db.issuePeople.push({ issueId: id, personId: r.pick(workers), personKind: 'user', role: 'responsible' })
      if (contactPool.length && r.chance(0.4))
        db.issuePeople.push({ issueId: id, personId: r.pick(contactPool).id, personKind: 'contact', role: 'consulted' })
      if (r.chance(0.3)) db.issuePeople.push({ issueId: id, personId: 'u-andy-egan', personKind: 'user', role: 'watcher' })

      db.activity.push({ id: `a-${id}-c`, entity: 'issue', entityId: id, projectId: project.id, actorId: creator, action: 'created', at: issue.createdAt })

      const commentCount = r.int(0, 3)
      for (let c = 0; c < commentCount; c++) {
        const author = r.pick(workers)
        db.comments.push({
          id: `cm-${id}-${c}`,
          issueId: id,
          authorId: author,
          body: r.pick([
            'Checked on site this morning. Still open, photos attached.',
            'Talked to the GC, they can get to it Thursday.',
            'Vendor confirmed replacement ships tomorrow.',
            'Updated the drawing set, see rev C.',
            'Owner rep approved the approach on today\'s call.',
            'Waiting on IT for the VLAN info before I can test.',
            'Tested after the fix, looks good from FOH.',
          ]),
          mentionIds: [],
          createdAt: ts(createdOffset + c + 1, 11 + c),
        })
      }
      if (closed) {
        db.activity.push({
          id: `a-${id}-s`,
          entity: 'issue',
          entityId: id,
          projectId: project.id,
          actorId: assignee,
          action: 'updated',
          field: 'status',
          oldValue: 'In Progress',
          newValue: status,
          at: `${issue.closedDate}T16:00:00.000Z`,
        })
      }
    })
  })

  // ---------- Teams, sprints, PTO and the team schedule ----------
  const year = now().getFullYear()
  ;[year - 1, year, year + 1].forEach((y) => {
    ;([
      ['US', `${y}-01-01`, 'New Year\'s Day'],
      ['US', `${y}-05-25`, 'Memorial Day'],
      ['US', `${y}-07-04`, 'Independence Day'],
      ['US', `${y}-09-07`, 'Labor Day'],
      ['US', `${y}-11-26`, 'Thanksgiving'],
      ['US', `${y}-11-27`, 'Day after Thanksgiving'],
      ['US', `${y}-12-25`, 'Christmas Day'],
      ['IN', `${y}-01-01`, 'New Year\'s Day'],
      ['IN', `${y}-01-26`, 'Republic Day'],
      ['IN', `${y}-03-04`, 'Holi'],
      ['IN', `${y}-08-15`, 'Independence Day'],
      ['IN', `${y}-10-02`, 'Gandhi Jayanti'],
      ['IN', `${y}-11-08`, 'Diwali'],
      ['IN', `${y}-12-25`, 'Christmas Day'],
    ] as const).forEach(([set, date, label], i) =>
      db.timeOff.push({ id: `h-${set}-${y}-${i}`, userId: null, holidaySet: set, type: 'Holiday', label, start: date, end: date }),
    )
  })
  keepRandomStream(r, des.length + programmers.length + byRole('cad').length, today)
  const finishSchedule = seedSchedule(db, today, AVATAR_COLORS)

  db.assignmentRequests.push(
    {
      id: 'ar-1',
      projectId: 'p-p-1085',
      requestedById: 'u-leah-novak',
      workType: 'CD DI',
      start: db.sprints[7].start,
      end: db.sprints[8].end,
      allocation: 50,
      notes: 'Need a DE for control room DI package after handoff meeting',
      status: 'Pending',
      createdAt: ts(-2),
    },
    {
      id: 'ar-2',
      projectId: 'p-p-1063',
      requestedById: 'u-priya-raman',
      workType: 'BOM Review',
      start: db.sprints[7].start,
      end: db.sprints[7].end,
      allocation: 50,
      notes: 'Second set of eyes on the replay system BOM',
      status: 'Pending',
      createdAt: ts(-1),
    },
    {
      id: 'ar-3',
      projectId: 'p-p-1071',
      requestedById: 'u-marcus-bell',
      workType: 'Commissioning',
      start: db.sprints[8].start,
      end: db.sprints[8].end,
      allocation: 100,
      notes: 'Commissioning for the main room DSP and FOH. Rack build wraps the week before.',
      status: 'Pending',
      createdAt: `${iso(0)}T09:20:00.000Z`,
    },
    {
      id: 'ar-5',
      projectId: 'p-p-1078',
      requestedById: 'u-tom-okafor',
      workType: 'Programming',
      start: db.sprints[7].start,
      end: db.sprints[7].end,
      allocation: 100,
      notes: 'Control system programming for the studio wing',
      status: 'Declined',
      createdAt: `${iso(-6)}T15:10:00.000Z`,
      decidedById: 'u-dana-whitfield',
      decidedAt: `${iso(-5)}T13:30:00.000Z`,
      decisionNote: `No programmer has room in Sprint ${db.sprints[7].number}. Resubmit for Sprint ${db.sprints[8].number} or split it at 50%.`,
    },
  )
  // An unscheduled request: the PM knows the work is coming but not when
  db.assignmentRequests.push({
    id: 'ar-6',
    projectId: 'p-p-1057',
    requestedById: 'u-marcus-bell',
    workType: 'Change Order',
    start: null,
    end: null,
    allocation: 50,
    notes: 'Owner is adding two IMAG cameras. CO package once the scope letter comes in, likely after the holidays.',
    status: 'Pending',
    createdAt: `${iso(-1)}T19:20:00.000Z`,
  })
  // One approved request, tied to a booking that already exists
  const approvedBooking = db.assignments.find((a) => a.projectId === 'p-p-1042' && a.start > today)
  if (approvedBooking)
    db.assignmentRequests.push({
      id: 'ar-4',
      projectId: 'p-p-1042',
      requestedById: 'u-marcus-bell',
      workType: approvedBooking.workType,
      start: approvedBooking.start,
      end: approvedBooking.end,
      allocation: approvedBooking.allocation,
      notes: 'Keep the same engineer from DI if we can',
      status: 'Approved',
      createdAt: `${iso(-8)}T14:00:00.000Z`,
      decidedById: 'u-dana-whitfield',
      decidedAt: `${iso(-7)}T16:45:00.000Z`,
      assignedUserId: approvedBooking.userId,
      assignmentId: approvedBooking.id,
      decisionNote: '',
    })

  // ---------- Documents and revisions ----------
  db.projects.forEach((project) => {
    const pc = project.code.toLowerCase()
    const team = db.projectMembers.filter((m) => m.projectId === project.id)
    const de = team.find((m) => m.role === 'de')?.userId ?? project.pmId
    const rooms = db.locations.filter((l) => l.projectId === project.id).map((l) => l.room)

    // BOM with three revisions
    const baseLines: BomLine[] = r.sample(GEAR, 9).map((g) => ({
      partNumber: g.part,
      manufacturer: g.manufacturer,
      description: g.description,
      qty: r.int(1, 12),
      room: r.pick(rooms),
    }))
    const spare = GEAR.find((g) => !baseLines.some((l) => l.partNumber === g.part)) ?? GEAR[0]
    const revBFixed: BomLine[] = baseLines
      .map((l, i) => (i === 2 ? { ...l, qty: l.qty + 2 } : l))
      .filter((_, i) => i !== 5)
      .concat({ partNumber: spare.part, manufacturer: spare.manufacturer, description: spare.description, qty: 4, room: r.pick(rooms) })
    const revC = revBFixed.map((l, i) => (i === 0 ? { ...l, qty: Math.max(1, l.qty - 1) } : l))
    const bomId = `d-${pc}-bom`
    const bomRevs: DocumentRevision[] = [
      { id: `${bomId}-a`, documentId: bomId, label: 'Rev A', purpose: 'For Review', status: 'superseded', issuedById: de, issuedAt: ts(-70), changeSummary: 'Initial BOM from sales handoff', sharePointVersionId: '1.0', bomLines: baseLines },
      { id: `${bomId}-b`, documentId: bomId, label: 'Rev B', purpose: 'For Review', status: 'superseded', issuedById: de, issuedAt: ts(-40), changeSummary: 'Value engineering: removed one line, added spares', sharePointVersionId: '2.0', bomLines: revBFixed },
      { id: `${bomId}-c`, documentId: bomId, label: 'Rev C', purpose: 'IFC', status: 'current', issuedById: de, issuedAt: ts(-12), changeSummary: 'Quantities matched to IFC drawings', sharePointVersionId: '3.0', bomLines: revC },
    ]
    db.documents.push({ id: bomId, projectId: project.id, type: 'BOM', number: `${project.code}-BOM`, title: 'Bill of Materials', sharePointItemId: `sp-${bomId}`, currentRevisionId: `${bomId}-c` })
    db.revisions.push(...bomRevs)

    // Drawing set. Projects still in handoff or engineering only have progress sets: no DI or IFC yet.
    const early = project.stage === 'handoff' || project.stage === 'engineering'
    const dwgId = `d-${pc}-dwg`
    db.documents.push({ id: dwgId, projectId: project.id, type: 'Drawing Set', number: `${project.code}-AV`, title: 'AV Drawing Set', sharePointItemId: `sp-${dwgId}`, currentRevisionId: `${dwgId}-2` })
    db.revisions.push(
      { id: `${dwgId}-0`, documentId: dwgId, label: early ? 'Progress set 1' : 'DI', purpose: early ? 'Draft' : 'For Review', status: 'superseded', issuedById: de, issuedAt: ts(-80), changeSummary: early ? 'First pass for internal review' : 'Design intent set', sharePointVersionId: '1.0' },
      { id: `${dwgId}-1`, documentId: dwgId, label: early ? 'Progress set 2' : 'IFC Rev 1', purpose: early ? 'Draft' : 'IFC', status: 'superseded', issuedById: de, issuedAt: ts(-45), changeSummary: early ? 'Rack elevations and block diagrams added' : 'Issued for construction', sharePointVersionId: '2.0' },
      { id: `${dwgId}-2`, documentId: dwgId, label: early ? 'Progress set 3' : 'IFC Rev 2', purpose: early ? 'Draft' : 'IFC', status: 'current', issuedById: de, issuedAt: ts(-9), changeSummary: 'Camera 3 relocated, added stage pockets SP-14 and SP-15', sharePointVersionId: '3.0' },
    )

    // Change orders
    ;[1, 2, 3].forEach((n) => {
      const coId = `d-${pc}-co${n}`
      const signed = n < 3
      db.documents.push({ id: coId, projectId: project.id, type: 'Change Order', number: `CO-00${n}`, title: ['Add confidence monitor', 'Owner furnished equipment integration', 'Second IFB for talent'][n - 1], sharePointItemId: `sp-${coId}`, currentRevisionId: `${coId}-${signed ? 's' : 'd'}` })
      const value = r.int(2, 40) * 500
      db.revisions.push({ id: `${coId}-d`, documentId: coId, label: 'Draft', purpose: 'Draft', status: signed ? 'superseded' : 'current', issuedById: project.pmId, issuedAt: ts(-30 + n * 6), changeSummary: 'Draft for owner review', sharePointVersionId: '1.0', value })
      if (signed)
        db.revisions.push({ id: `${coId}-s`, documentId: coId, label: 'Signed', purpose: 'Signed', status: 'current', issuedById: project.pmId, issuedAt: ts(-24 + n * 6), changeSummary: 'Signed by owner', sharePointVersionId: '2.0', value })
    })

    // Fixed minutes so these rows do not shift the random stream for later seed data
    const fixedTs = (offset: number, hour: number) => `${iso(offset)}T${String(hour).padStart(2, '0')}:15:00.000Z`
    // Submittal: equipment cut sheets, resubmitted after architect comments
    const subId = `d-${pc}-sub1`
    db.documents.push({ id: subId, projectId: project.id, type: 'Submittal', number: `${project.code}-SUB-01`, title: 'Display and mount cut sheets', sharePointItemId: `sp-${subId}`, currentRevisionId: `${subId}-1` })
    db.revisions.push(
      { id: `${subId}-0`, documentId: subId, label: 'Rev 0', purpose: 'For Review', status: 'superseded', issuedById: de, issuedAt: fixedTs(-50, 10), changeSummary: 'Initial submittal to architect', sharePointVersionId: '1.0' },
      { id: `${subId}-1`, documentId: subId, label: 'Rev 1', purpose: 'For Review', status: 'current', issuedById: de, issuedAt: fixedTs(-33, 10), changeSummary: 'Resubmitted with seismic mount data per architect comments', sharePointVersionId: '2.0' },
    )

    db.transmittals.push(
      { id: `t-${dwgId}-1`, documentId: dwgId, revisionId: `${dwgId}-1`, sentTo: ['GC project manager', 'Electrical contractor'], sentById: project.pmId, sentAt: fixedTs(-45, 15), note: early ? 'Progress set for coordination' : 'IFC Rev 1 for rough in' },
      { id: `t-${dwgId}-2`, documentId: dwgId, revisionId: `${dwgId}-2`, sentTo: ['GC project manager', 'Owner rep'], sentById: project.pmId, sentAt: ts(-9, 14), note: early ? 'Progress set for coordination' : 'IFC Rev 2 for coordination' },
      { id: `t-${bomId}-c`, documentId: bomId, revisionId: `${bomId}-c`, sentTo: ['Procurement', 'Install lead'], sentById: de, sentAt: fixedTs(-12, 16), note: 'Rev C released for ordering' },
      { id: `t-${subId}-0`, documentId: subId, revisionId: `${subId}-0`, sentTo: ['Architect', 'Owner rep'], sentById: project.pmId, sentAt: fixedTs(-50, 13), note: 'For review and approval' },
      { id: `t-${subId}-1`, documentId: subId, revisionId: `${subId}-1`, sentTo: ['Architect'], sentById: project.pmId, sentAt: fixedTs(-33, 11), note: 'Resubmittal addressing comments 1 to 4' },
      { id: `t-d-${pc}-co1-s`, documentId: `d-${pc}-co1`, revisionId: `d-${pc}-co1-s`, sentTo: ['Owner rep', 'Accounting'], sentById: project.pmId, sentAt: fixedTs(-17, 9), note: 'Signed CO for billing' },
    )
  })

  // Tie a few issues to the drawing revision they were found on
  db.issues.filter((_, i) => i % 7 === 0).forEach((i) => {
    i.documentRevisionId = `d-${db.projects.find((p) => p.id === i.projectId)!.code.toLowerCase()}-dwg-2`
  })

  // ---------- Purchase orders and shipments ----------
  let poSeq = 4500
  let shipSeq = 0
  db.projects.forEach((project) => {
    if (project.stage === 'handoff') return
    const rooms = db.locations.filter((l) => l.projectId === project.id).map((l) => l.room)
    const poCount = r.int(3, 5)
    for (let n = 0; n < poCount; n++) {
      const poId = `po-${++poSeq}`
      const orderedOffset = -r.int(20, 70)
      db.purchaseOrders.push({
        id: poId,
        projectId: project.id,
        number: `PO-${poSeq}`,
        vendor: r.pick(VENDORS),
        orderedAt: iso(orderedOffset),
        neededBy: shiftISO(project.installDate, -r.int(3, 10)),
      })
      const lines: PoLine[] = r.sample(GEAR, r.int(2, 4)).map((g, li) => ({
        id: `${poId}-l${li}`,
        poId,
        partNumber: g.part,
        description: g.description,
        qty: r.int(1, 10),
        receivedQty: 0,
        room: r.pick(rooms),
      }))
      db.poLines.push(...lines)

      const roll = r.next()
      const carrier = r.pick(CARRIERS)
      const tracking = carrier === 'UPS' ? `1Z${r.int(100000, 999999)}${r.int(1000000000, 9999999999)}` : String(r.int(100000000000, 999999999999))
      const shipOffset = orderedOffset + r.int(5, 20)
      let status: Shipment['status']
      let eta: string | null = iso(shipOffset + r.int(3, 9))
      let deliveredDate: string | null = null
      if (roll < 0.15) {
        status = 'Ordered'
        eta = null
      } else if (roll < 0.45) {
        status = 'Received'
        deliveredDate = iso(Math.min(-1, shipOffset + 5))
        lines.forEach((l) => (l.receivedQty = l.qty))
      } else if (roll < 0.6) {
        status = 'Delivered'
        deliveredDate = iso(Math.min(-1, shipOffset + 5))
      } else if (roll < 0.8) {
        status = 'In Transit'
        eta = iso(r.int(1, 12))
      } else {
        status = 'Delayed'
        eta = shiftISO(project.installDate, r.int(2, 14))
      }
      db.shipments.push({
        id: `sh-${++shipSeq}`,
        poId,
        carrier,
        trackingNumber: status === 'Ordered' ? '' : tracking,
        shipDate: status === 'Ordered' ? null : iso(shipOffset),
        eta,
        deliveredDate,
        status,
        lineIds: lines.map((l) => l.id),
        receivedById: status === 'Received' ? db.projectMembers.find((m) => m.projectId === project.id && m.role === 'lead')?.userId ?? null : null,
        sourceEmailId: null,
      })
    }
  })

  // Gear needed over six weeks ago has long since landed. Keep late shipments to work that is still ahead.
  db.shipments.forEach((s) => {
    const po = db.purchaseOrders.find((p) => p.id === s.poId)!
    if (s.status === 'Received' || daysPast(po.neededBy) <= 45) return
    const project = db.projects.find((p) => p.id === po.projectId)!
    s.status = 'Received'
    s.trackingNumber ||= s.carrier === 'UPS' ? `1Z${po.number.slice(3)}0${s.id.slice(3)}4417` : `7781${po.number.slice(3)}${s.id.slice(3).padStart(3, '0')}`
    s.shipDate ??= shiftISO(po.neededBy, -9)
    s.deliveredDate = shiftISO(po.neededBy, -3)
    s.eta = s.deliveredDate
    s.receivedById = db.projectMembers.find((m) => m.projectId === project.id && m.role === 'lead')?.userId ?? null
    db.poLines.filter((l) => s.lineIds.includes(l.id)).forEach((l) => (l.receivedQty = l.qty))
  })

  // Inbound emails: most matched, two need review
  db.shipments.slice(0, 6).forEach((s, i) => {
    const po = db.purchaseOrders.find((p) => p.id === s.poId)!
    if (!s.trackingNumber) return
    const id = `em-${i + 1}`
    s.sourceEmailId = id
    db.inboundEmails.push({
      id,
      from: `orders@${slug(po.vendor)}.example`,
      subject: `Shipment notification for ${po.number}`,
      body: `Your order ${po.number} has shipped via ${s.carrier}. Tracking ${s.trackingNumber}. Estimated delivery ${s.eta ?? 'TBD'}.`,
      receivedAt: `${s.shipDate}T13:05:00.000Z`,
      extracted: { poNumber: po.number, vendor: po.vendor, carrier: s.carrier, trackingNumber: s.trackingNumber, shipDate: s.shipDate ?? undefined, eta: s.eta ?? undefined },
      matchedPoId: po.id,
      reviewStatus: 'matched',
    })
  })
  db.inboundEmails.push(
    {
      id: 'em-90',
      from: 'noreply@freightquote.example',
      subject: 'BOL 778120 pickup confirmed',
      body: 'Pickup confirmed for 3 pallets. Reference: Grace Fellowship LED wall. Carrier Estes Freight, PRO 0412235567.',
      receivedAt: ts(-1, 16),
      extracted: { carrier: 'Estes Freight', trackingNumber: '0412235567' },
      matchedPoId: null,
      reviewStatus: 'needs review',
    },
    {
      id: 'em-91',
      from: 'support@summitproaudio.example',
      subject: 'Backorder notice',
      body: 'Item LA12X is on backorder. New ship date in 3 weeks. Customer PO not referenced.',
      receivedAt: ts(0, 8),
      extracted: { vendor: 'Summit Pro Audio' },
      matchedPoId: null,
      reviewStatus: 'needs review',
    },
  )

  // Three open POs on Harbor Point that the sample forwarded emails ship (see data/api/shippingIntake.ts).
  // Fixed values so the forwarded email demo always lands the same way.
  const harbor = db.projects.find((p) => p.code === 'P-1071')
  if (harbor) {
    const harborRooms = db.locations.filter((l) => l.projectId === harbor.id).map((l) => l.room)
    const room = (i: number) => harborRooms[i % harborRooms.length] ?? 'Sanctuary'
    const demoPos: [string, string, number, number, [string, number][]][] = [
      ['4601', 'Northline AV Supply', -12, 20, [['DM-NVX-363', 6], ['MX-55', 4]]],
      ['4602', 'Crestview Distribution', -18, 10, [['CP4N', 1], ['M4250-26G4F', 2]]],
      ['4603', 'Keystone Lighting Supply', -15, 14, [['ION-XE20', 1], ['ST-1100', 3]]],
    ]
    demoPos.forEach(([num, vendor, ordered, needed, parts], pi) => {
      const poId = `po-${num}`
      db.purchaseOrders.push({ id: poId, projectId: harbor.id, number: `PO-${num}`, vendor, orderedAt: iso(ordered), neededBy: iso(needed) })
      const lines: PoLine[] = parts.map(([part, qty], li) => ({
        id: `${poId}-l${li}`,
        poId,
        partNumber: part,
        description: GEAR.find((g) => g.part === part)?.description ?? part,
        qty,
        receivedQty: 0,
        room: room(pi + li),
      }))
      db.poLines.push(...lines)
      db.shipments.push({
        id: `sh-${num}`,
        poId,
        carrier: '',
        trackingNumber: '',
        shipDate: null,
        eta: null,
        deliveredDate: null,
        status: 'Ordered',
        lineIds: lines.map((l) => l.id),
        receivedById: null,
        sourceEmailId: null,
      })
    })
  }

  // People and projects that only the schedule knows about, added after the random loops
  finishSchedule()

  db.users.forEach((u) =>
    (['inApp', 'email', 'teams'] as const).forEach((channel) =>
      db.notificationPrefs.push({ userId: u.id, channel, frequency: channel === 'teams' && u.region === 'GCC India' ? 'daily' : 'instant' }),
    ),
  )

  // ---------- Commissioning checklists (fixed values, no random calls) ----------
  seedChecklists(db, iso)

  // ---------- Drawings: company defaults and each project's DE checklist (fixed values) ----------
  seedDrawings(db, iso)

  // ---------- The demo script's three moments (fixed values, no random calls) ----------
  seedDemoStory(db)

  // ---------- Notifications and outbox, replayed through notify() ----------
  // This week's Monday "your sprint" emails, then everything else replayed
  const monday = weekStartOf(today)
  const mondayAt = `${monday}T11:00:00.000Z`
  buildSprintSummaries(db, monday, mondayAt < now().toISOString() ? mondayAt : now().toISOString())
  seedNotifications(db)

  // ---------- Punch list (after notifications: a walk is quiet until it is assigned) ----------
  seedPunch(db)

  // ---------- Client portal: owner rep login, sign off requests, shared documents ----------
  seedPortal(db)

  // ---------- Change orders: priced, approved and signed history behind the CO documents (fixed values) ----------
  seedChangeOrders(db, `${today}T00:00:00.000Z`)
  // ---------- Sales handoff: recently converted projects from D365 (fixed values, before status reports) ----------
  seedConversions(db)

  // ---------- Status reports: key people, milestones, billing log, past reports (fixed values) ----------
  // ---------- RFIs and submittals (before status reports so published reports carry the RFI log) ----------
  seedRfisAndSubmittals(db, today)

  seedClosedOutProject(db, today)
  seedProjectStatus(db, today)

  // ---------- Daily site logs on projects with crews on site (fixed values) ----------
  seedSiteLogs(db, today)

  // ---------- D365 project headers and Items Required (fixed values, after POs and status data) ----------
  seedD365Records(db)
  // Signed COs put their equipment on the IR; CO lines link to IR lines and RFIs (fixed values)
  linkSeedChangeOrders(db)
  // ---------- Generated Div documents: RFI, transmittal, CO draft (fixed values) ----------
  seedGeneratedDocuments(db, today)

  // ---------- Risk register (fixed values) ----------
  seedRisks(db, today)

  // ---------- Meeting minutes (fixed values) ----------
  seedMinutes(db, today)

  // ---------- Racks for QR labels (fixed values) ----------
  seedRacks(db)

  // ---------- Timesheets: six weeks from bookings (fixed values) ----------
  seedTimesheets(db, today)

  // ---------- Travel and expenses (fixed values) ----------
  seedExpenses(db, today)

  // ---------- Weekly client update history (fixed values) ----------
  seedClientUpdates(db, today)
  // ---------- Project budgets: sold labor, equipment and other costs (fixed values, after D365 and timesheets) ----------
  seedBudgets(db, today)

  // ---------- Warranty, service handoff and hypercare (fixed values, adds closed out P-1019) ----------
  seedService(db, today)

  // ---------- Client portal hub: invites, contractor, conversation, training library (fixed values) ----------
  seedPortalHub(db, today)

  // ---------- Lessons learned and project templates (fixed values) ----------
  seedLessons(db, today)

  // ---------- Closeout: package, training, final acceptance (fixed values, after service and lessons) ----------
  seedCloseout(db, today)

  // ---------- Feature requests board (fixed values) ----------
  seedFeatureRequests(db, today)

  // Last: people see only the D365 number. Keep the P- key internal.
  return showD365Numbers(db)
}

/**
 * The seed is keyed on short P- codes (P-1042). Users should only ever see the
 * D365 Project ID, so swap every P- code in visible text (titles, document
 * numbers, notifications, file names) for the project's number and keep the
 * short code as the hidden `key`. Ids are lowercase (p-p-1042) and stay as they are.
 */
export function showD365Numbers(db: DemoDatabase): DemoDatabase {
  const map = new Map(
    db.projects.map((p) => [p.key ?? p.code, p.number] as const).filter(([k]) => /^P-\d+$/.test(k)),
  )
  if (!map.size) return db
  const re = new RegExp(`\\b(${[...map.keys()].join('|')})\\b`, 'g')
  const swapped = JSON.parse(JSON.stringify(db), (_k, v) => (typeof v === 'string' && v.includes('P-') ? v.replace(re, (c) => map.get(c)!) : v)) as DemoDatabase
  swapped.projects.forEach((p) => {
    const old = [...map.entries()].find(([, n]) => n === p.number)
    if (old) p.key = old[0]
  })
  return swapped
}

export function seedSummary(db: DemoDatabase) {
  return Object.fromEntries(Object.entries(db).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).length]))
}

