import { latency, read } from '../store'
import type { Id, Issue, IssueStatus } from '../types'
import { ISSUE_STATUSES } from '../types'
import { reopenIssue } from './issueDetail'
import { isClosed, issueNumber, updateIssue } from './issues'

/**
 * Board moves. Dragging a card to another column, or picking a column from
 * the card's menu, changes the field the board is grouped by. Every move goes
 * through updateIssue or reopenIssue, so it is audited and notifies like any
 * other change.
 */

export const BOARD_GROUPS = ['status', 'assignee', 'system'] as const
export type BoardGroupBy = (typeof BOARD_GROUPS)[number]

/** Column key for issues with no assignee or no system. */
export const BOARD_NONE = ''

export type BoardMoveResult =
  /** The issue changed */
  | { kind: 'moved'; issue: Issue }
  /** Already in that column, nothing to do */
  | { kind: 'unchanged' }
  /** Closing needs a note: show the close dialog for this status */
  | { kind: 'needsCloseNote'; status: Extract<IssueStatus, 'Complete' | 'Cancelled'> }

/** What a drop means before anything is written. Pure, so the rules are easy to test. */
export function planBoardMove(
  issue: Pick<Issue, 'status' | 'assigneeId' | 'system'>,
  groupBy: BoardGroupBy,
  toKey: string,
): { kind: 'unchanged' } | { kind: 'needsCloseNote'; status: 'Complete' | 'Cancelled' } | { kind: 'reopen'; status: IssueStatus } | { kind: 'patch'; patch: Partial<Issue> } {
  if (groupBy === 'status') {
    if (!(ISSUE_STATUSES as readonly string[]).includes(toKey)) throw new Error('Unknown status')
    const status = toKey as IssueStatus
    if (status === issue.status) return { kind: 'unchanged' }
    if (status === 'Complete' || status === 'Cancelled') return { kind: 'needsCloseNote', status }
    if (isClosed(issue.status)) return { kind: 'reopen', status }
    return { kind: 'patch', patch: { status } }
  }
  if (groupBy === 'assignee') {
    const assigneeId = toKey === BOARD_NONE ? null : toKey
    return assigneeId === issue.assigneeId ? { kind: 'unchanged' } : { kind: 'patch', patch: { assigneeId } }
  }
  return toKey === issue.system ? { kind: 'unchanged' } : { kind: 'patch', patch: { system: toKey } }
}

/**
 * Move an issue to a board column. Closing is not done here: it returns
 * needsCloseNote and the screen asks for the note, then calls closeIssue.
 */
export async function moveIssueOnBoard(issueId: Id, groupBy: BoardGroupBy, toKey: string): Promise<BoardMoveResult> {
  await latency()
  const db = read()
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue) throw new Error('Issue not found')
  const plan = planBoardMove(issue, groupBy, toKey)
  if (plan.kind === 'unchanged' || plan.kind === 'needsCloseNote') return plan
  if (plan.kind === 'reopen') return { kind: 'moved', issue: await reopenIssue(issueId, plan.status) }
  if (groupBy === 'assignee' && plan.patch.assigneeId) {
    const onTeam = db.projectMembers.some((m) => m.projectId === issue.projectId && m.userId === plan.patch.assigneeId)
    if (!onTeam) {
      const name = db.users.find((u) => u.id === plan.patch.assigneeId)?.name ?? 'That person'
      const code = db.projects.find((p) => p.id === issue.projectId)?.code ?? 'this project'
      throw new Error(`${name} is not on the ${code} team, so ${issueNumber(issue.seq)} cannot go to them`)
    }
  }
  return { kind: 'moved', issue: await updateIssue(issueId, plan.patch) }
}
