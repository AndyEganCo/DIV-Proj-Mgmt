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
    expect(issueKey(42)).toBe('T-0042')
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
      'New issue T-0042: FOH rack power',
      'T-0042 assigned to you: FOH rack power',
      'Marcus Bell mentioned you on T-0042: FOH rack power',
      'T-0042 is now In Progress: FOH rack power',
      'T-0042 closed: FOH rack power',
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
    for (const f of ['layout.ts', 'notifications.ts', 'jobs.ts']) {
      const src = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'src/emails', f)))
      const copy = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'supabase/functions/send-issue-emails/emails', f)))
      expect(copy, f).toBe(src)
    }
  })
})
