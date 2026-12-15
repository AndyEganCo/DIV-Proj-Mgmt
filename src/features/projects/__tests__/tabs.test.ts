import { describe, expect, it } from 'vitest'
import { projectFocusFor } from '@/data/api'
import { activeTabFor, PROJECT_TABS, splitProjectTabs } from '../tabs'

const members = [
  { projectId: 'p1', userId: 'pm', role: 'pm' as const },
  { projectId: 'p1', userId: 'de', role: 'de' as const },
  { projectId: 'p1', userId: 'lead', role: 'lead' as const },
]
const user = (id: string, title = '', appRole: 'member' | 'admin' = 'member') => ({ id, title, appRole }) as never

describe('projectFocusFor', () => {
  it('uses the project role first', () => {
    expect(projectFocusFor(user('pm'), 'p1', { projectMembers: members as never })).toBe('pm')
    expect(projectFocusFor(user('de'), 'p1', { projectMembers: members as never })).toBe('engineering')
    expect(projectFocusFor(user('lead', 'Director'), 'p1', { projectMembers: members as never })).toBe('field')
  })
  it('falls back to app role and title off the project', () => {
    const db = { projectMembers: [] }
    expect(projectFocusFor(user('x', 'Director of Engineering'), 'p1', db)).toBe('leadership')
    expect(projectFocusFor(user('x', 'Sales', 'admin'), 'p1', db)).toBe('leadership')
    expect(projectFocusFor(user('x', 'Install Lead'), 'p1', db)).toBe('field')
    expect(projectFocusFor(user('x', 'Design Engineer'), 'p1', db)).toBe('engineering')
    expect(projectFocusFor(user('x', 'Account Executive'), 'p1', db)).toBe('general')
  })
})

describe('splitProjectTabs', () => {
  it('keeps every tab reachable exactly once', () => {
    for (const focus of ['pm', 'engineering', 'field', 'leadership', 'general'] as const) {
      const { primary, more } = splitProjectTabs(focus, '')
      expect([...primary, ...more].map((t) => t.to).sort()).toEqual(PROJECT_TABS.map((t) => t.to).sort())
      expect(primary.length).toBeLessThanOrEqual(9)
    }
  })
  it('shows the open tab in the strip even when it lives under More', () => {
    const { primary, more } = splitProjectTabs('field', 'budget')
    expect(primary.at(-1)?.label).toBe('Budget')
    expect(more.some((t) => t.to === 'budget')).toBe(false)
  })
  it('shows every switched on tab in one fixed row on beta', () => {
    const on = (k: string) => ['projects', 'issues', 'checklists', 'meeting', 'statusReports', 'portal', 'rfis', 'shipping'].includes(k)
    const first = splitProjectTabs('field', '', on as never, 'beta')
    const picked = splitProjectTabs('field', 'meeting', on as never, 'beta')
    expect(first.more).toEqual([])
    expect(first.primary.map((t) => t.label)).toEqual([
      'Overview', 'Issues', 'Checklists', 'Meeting', 'RFIs', 'Shipping', 'Status report', 'Client portal',
    ])
    expect(picked.primary).toEqual(first.primary)
    expect(splitProjectTabs('pm', '', on as never, 'beta').primary).toEqual(first.primary)
  })
  it('finds the tab from a nested path', () => {
    expect(activeTabFor('/projects/p1/rfis/r2', 'p1')).toBe('rfis')
    expect(activeTabFor('/projects/p1', 'p1')).toBe('')
    expect(activeTabFor('/issues', 'p1')).toBeNull()
  })
})
