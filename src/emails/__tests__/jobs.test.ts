import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatEmailDate, issueKey, renderEmailJob, type EmailJob } from '../jobs'
import { EMAIL_SETTINGS_URL } from '../notifications'

const job = (over: Partial<EmailJob> = {}): EmailJob => ({
  id: 7,
  kind: 'assigned',
  to: 'jordan.pike@onediversified.com',
  actor: 'Marcus Bell',
  issue: {
    projectId: 'p-1',
    projectLabel: 'HOWATLAN-0020648 The Village Phase 2',
    issueId: 'i-9',
    seq: 42,
    title: 'FOH rack power',
    status: 'In Progress',
    priority: 'High',
    dueDate: '2026-12-18',
    closedDate: null,
    nextStep: 'EC to confirm circuit',
    assignee: 'Jordan Pike',
    owner: 'Marcus Bell',
  },
  ...over,
})

describe('issue email jobs', () => {
  it('formats keys and dates like the app', () => {
    expect(issueKey(42)).toBe('#42')
    expect(issueKey(null)).toBe('Issue')
    expect(formatEmailDate('2026-12-18')).toBe('Fri, Dec 18')
    expect(formatEmailDate('soon')).toBeNull()
  })

  it('renders each kind with the issue link and a settings link', () => {
    const subjects = (['created', 'assigned', 'mentioned', 'status', 'closed'] as const).map((kind) => {
      const e = renderEmailJob(job({ kind, from: 'Not Started', comment: 'Can you check the panel?' }))!
      expect(e.html).toContain('https://beta.divprojmgmt.com/projects/p-1/issues/i-9')
      expect(e.html).toContain(EMAIL_SETTINGS_URL)
      expect(e.text).toContain(EMAIL_SETTINGS_URL)
      expect(e.to).toBe('jordan.pike@onediversified.com')
      return e.subject
    })
    expect(subjects).toEqual([
      'New issue: FOH rack power',
      'Assigned to you: FOH rack power',
      'Marcus Bell mentioned you: FOH rack power',
      'Now In Progress: FOH rack power',
      'Closed: FOH rack power',
    ])
  })

  it('escapes what people typed and keeps the subject on one line', () => {
    const e = renderEmailJob(job({ kind: 'mentioned', comment: '<img src=x onerror=alert(1)>', issue: { ...job().issue, title: 'Bad\r\nBcc: someone@example.com' } }))!
    expect(e.html).not.toContain('<img src=x')
    expect(e.subject).not.toMatch(/[\r\n]/)
  })

  it('refuses a bad address or a missing issue', () => {
    expect(renderEmailJob(job({ to: 'a@b.com, c@d.com' }))).toBeNull()
    expect(renderEmailJob(job({ to: 'not an email' }))).toBeNull()
    expect(renderEmailJob({ ...job(), issue: { ...job().issue, issueId: '' } })).toBeNull()
  })

  it('the Edge Function has the same email code (run npm run emails:build)', () => {
    for (const f of ['layout.ts', 'notifications.ts', 'jobs.ts', 'digest.ts']) {
      const src = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'src/emails', f)))
      const copy = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'supabase/functions/send-issue-emails/emails', f)))
      expect(copy, f).toBe(src)
    }
  })
})

describe('project numbers in email links', () => {
  it('swaps the project id for its D365 number, and keeps the id when the number is unknown', async () => {
    const { withProjectNumber, renderEmailJob } = await import('../jobs')
    const job = { id: 1, kind: 'assigned' as const, to: 'a@example.com', actor: 'Sam', issue: { projectId: 'p-1', projectLabel: 'X', issueId: 'i-9', seq: 9, title: 'Rack' } }
    expect(renderEmailJob(withProjectNumber(job, { 'p-1': 'HOWATLAN-0017325' }))!.html).toContain('/projects/HOWATLAN-0017325/issues/i-9')
    expect(renderEmailJob(withProjectNumber(job, {}))!.html).toContain('/projects/p-1/issues/i-9')
  })

  it('swaps project ids in digest links', async () => {
    const { withProjectNumbers, projectIdInPath } = await import('../digest')
    expect(projectIdInPath('/projects/p-1/issues/i-9')).toBe('p-1')
    expect(projectIdInPath('/schedule')).toBeNull()
    const d = withProjectNumbers({ id: 1, to: 'a@example.com', date: '2026-12-15', total: 2, items: [{ kind: 'x', title: 'A', link: '/projects/p-1/issues/i-9' }, { kind: 'x', title: 'B', link: '/schedule' }] }, { 'p-1': 'HOWATLAN-0017325' })
    expect(d.items.map((i) => i.link)).toEqual(['/projects/HOWATLAN-0017325/issues/i-9', '/schedule'])
  })
})
