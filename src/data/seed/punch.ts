import { shiftISO, todayISO } from '@/lib/dates'
import type { DemoDatabase, Issue, IssuePriority, IssueStatus } from '../types'

/**
 * A punch walk the install lead did yesterday on the commissioning project,
 * plus a few older items. Fixed values only (no shared random stream), so this
 * seed does not shift any data generated after it.
 */
type Row = [room: number, title: string, system: string, priority: IssuePriority, status: IssueStatus, assigned: boolean, dueOffset: number | null, clientVisible: boolean]

const P1057: Row[] = [
  [0, 'Stage left wedge cable not dressed to the rail', 'PA / Loudspeakers', 'Low', 'Not Started', false, null, false],
  [0, 'House left delay speaker aimed high, re-aim per EASE', 'PA / Loudspeakers', 'High', 'Not Started', false, null, true],
  [0, 'Missing blank plate on DS floor box 3', 'Audio DSP', 'Low', 'Not Started', false, null, true],
  [0, 'Label on DMX node 2 does not match As Built', 'Lighting Control', 'Medium', 'Not Started', false, null, false],
  [1, 'Pit monitor mix feed hum, check ground lift', 'Audio DSP', 'High', 'In Progress', true, 2, false],
  [1, 'Pit rail stage box lid cracked', 'Audio DSP', 'Medium', 'Not Started', false, null, true],
  [2, 'Touch panel home page shows test button', 'Control System', 'Medium', 'In Progress', true, 3, true],
  [2, 'Booth patch bay row C unlabeled', 'Audio DSP', 'Medium', 'Not Started', false, null, false],
  [2, 'Program monitor speaker grille dented', 'PA / Loudspeakers', 'Low', 'Complete', true, -2, true],
  [3, 'Amp rack 2 rear door rubs on cable bundle', 'PA / Loudspeakers', 'Medium', 'Not Started', false, null, false],
  [3, 'Rack fan tray alarm LED on', 'Network', 'High', 'Waiting on Info', true, 1, false],
  [3, 'Velcro missing on rack 1 network patch', 'Network', 'Low', 'Complete', true, -4, false],
  [4, 'Studio theater wall plate 4 has paint on XLR', 'Audio DSP', 'Low', 'Not Started', false, null, true],
  [5, 'Rehearsal room display not centered on wall', 'Display Walls', 'Medium', 'Not Started', false, null, true],
]

export function seedPunch(db: DemoDatabase) {
  const today = todayISO()
  const project = db.projects.find((p) => p.code === 'P-1057')
  if (!project) return
  const rooms = db.locations.filter((l) => l.projectId === project.id)
  const members = db.projectMembers.filter((m) => m.projectId === project.id)
  const lead = members.find((m) => m.role === 'lead')?.userId ?? project.pmId
  const crew = members.filter((m) => m.role === 'installer' || m.role === 'programmer' || m.role === 'lead').map((m) => m.userId)
  let seq = Math.max(0, ...db.issues.filter((i) => i.projectId === project.id).map((i) => i.seq))
  const walkDay = shiftISO(today, -1)

  P1057.forEach(([room, title, system, priority, status, assigned, dueOffset, clientVisible], n) => {
    seq++
    const id = `i-${project.code.toLowerCase()}-${seq}`
    // Older items were logged on an earlier walk and are already moving
    const day = assigned ? shiftISO(today, -6) : walkDay
    const at = `${day}T${String(14 + Math.floor(n / 6)).padStart(2, '0')}:${String((n * 7) % 60).padStart(2, '0')}:00.000Z`
    const closed = status === 'Complete' || status === 'Cancelled'
    const issue: Issue = {
      id,
      projectId: project.id,
      seq,
      title,
      description: '',
      activityArea: 'Punch list',
      system,
      reason: '',
      locationId: rooms[room]?.id ?? null,
      priority,
      status,
      startDate: day,
      dueDate: dueOffset === null ? null : shiftISO(today, dueOffset),
      closedDate: closed ? shiftISO(today, -1) : null,
      nextStep: '',
      ownerPmId: project.pmId,
      assigneeId: assigned && crew.length ? crew[n % crew.length] : null,
      meetingAgenda: false,
      clientVisible,
      tags: ['punch'],
      documentRevisionId: null,
      blockedByIssueIds: [],
      createdAt: at,
      createdById: lead,
      updatedAt: at,
      updatedById: lead,
    }
    db.issues.push(issue)
    db.issuePeople.push({ issueId: id, personId: project.pmId, personKind: 'user', role: 'informComplete' })
    db.activity.push({ id: `a-${id}-c`, entity: 'issue', entityId: id, projectId: project.id, actorId: lead, action: 'created', field: 'punch walk', at })
  })
}
