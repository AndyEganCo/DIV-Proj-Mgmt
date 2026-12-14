import { normalizeRow } from '@/data/cloud/normalize'
import type { Issue, IssueComment } from '@/data/types'

describe('normalizing cloud rows', () => {
  it('fills an issue that was written without the app', () => {
    const raw = { id: 'i-x', projectId: 'p-1', seq: 9001, title: 'Test', status: 'In Progress', priority: 'Medium', dueDate: '2026-12-18', tags: [] }
    const i = normalizeRow('issues', raw, { created_at: '2026-12-14T18:04:27.71618+00:00', updated_at: '2026-12-14T18:05:00+00:00' }) as Issue
    expect(i).toMatchObject({ id: 'i-x', seq: 9001, title: 'Test', status: 'In Progress', dueDate: '2026-12-18', startDate: null, closedDate: null, locationId: null })
    expect(i.createdAt).toBe('2026-12-14T18:04:27.716Z')
    expect(i.updatedAt).toBe('2026-12-14T18:05:00.000Z')
    expect(i.blockedByIssueIds).toEqual([])
    expect(i.activityArea).toBe('')
  })

  it('keeps fields that are there', () => {
    const i = normalizeRow('issues', { createdAt: '2026-01-01T00:00:00.000Z', meetingAgenda: true }, {}) as Issue
    expect(i.createdAt).toBe('2026-01-01T00:00:00.000Z')
    expect(i.meetingAgenda).toBe(true)
    expect(i.title).toBe('Untitled issue')
  })

  it('fills comments and leaves other tables alone', () => {
    const c = normalizeRow('issue_comments', { id: 'c1', issueId: 'i-x' }, { created_at: '2026-12-14T00:00:00Z' }) as IssueComment
    expect(c).toMatchObject({ body: '', mentionIds: [], createdAt: '2026-12-14T00:00:00.000Z' })
    const org = { id: 'o', name: 'X' }
    expect(normalizeRow('organizations', org, {})).toBe(org)
  })
})
