import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUTH_TEMPLATES } from '../auth'
import { APP_ORIGIN, HEADER_URL, button, esc, safeHref } from '../layout'
import { issueAssignedEmail, issueClosedEmail, issueMentionedEmail, issueStatusChangedEmail, issueUrl } from '../notifications'
import { SAMPLE_ISSUE } from '../samples'

const urls = (html: string) => [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1])
const EMOJI = /\p{Extended_Pictographic}/u

describe('email layout', () => {
  it('escapes text people typed', () => {
    expect(esc(`<script>alert("x")</script> & 'y'`)).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;')
  })

  it('only links to https', () => {
    expect(() => safeHref('javascript:alert(1)')).toThrow()
    expect(() => safeHref('http://beta.divprojecthub.com')).toThrow()
    expect(safeHref('https://beta.divprojecthub.com/a?b=1&c=2')).toBe('https://beta.divprojecthub.com/a?b=1&amp;c=2')
  })

  it('gives Outlook a VML button with the same link', () => {
    const b = button('Open task', 'https://beta.divprojecthub.com/x')
    expect(b).toContain('<v:roundrect')
    expect(b.match(/href="https:\/\/beta\.divprojecthub\.com\/x"/g)).toHaveLength(2)
  })
})

describe('Supabase auth templates', () => {
  it('match the files in supabase/templates (run npm run emails:build)', () => {
    for (const t of AUTH_TEMPLATES) {
      const file = new TextDecoder().decode(readFileSync(path.resolve(process.cwd(), 'supabase/templates', t.file)))
      expect(file, t.file).toBe(t.html)
    }
  })

  it('link only to the beta site, through the confirm page', () => {
    for (const t of AUTH_TEMPLATES) {
      for (const u of urls(t.html)) expect(u.startsWith(APP_ORIGIN), `${t.file}: ${u}`).toBe(true)
      expect(t.html).not.toContain('ConfirmationURL')
      expect(t.html).toContain(HEADER_URL)
      expect(t.html).toMatch(/alt="Diversified Project Hub"/)
      expect(EMOJI.test(t.html + t.subject)).toBe(false)
      // Supabase fills only Go template fields; any other {{ would break the template
      for (const m of t.html.matchAll(/\{\{[^}]*\}\}/g)) expect(m[0]).toMatch(/^\{\{ \.(Token|TokenHash|Email|NewEmail) \}\}$/)
    }
  })

  it('sends a link and a code for sign in, and a code for reauthentication', () => {
    const byFile = Object.fromEntries(AUTH_TEMPLATES.map((t) => [t.file, t.html]))
    expect(byFile['magic-link.html']).toContain('/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email"')
    expect(byFile['magic-link.html']).toContain('{{ .Token }}')
    expect(byFile['invite.html']).toContain('type=invite')
    expect(byFile['email-change.html']).toContain('type=email_change')
    expect(byFile['email-change.html']).toContain('{{ .NewEmail }}')
    expect(byFile['reauthentication.html']).toContain('{{ .Token }}')
    expect(byFile['reauthentication.html']).not.toContain('token_hash')
    expect(byFile['reset-password.html']).toContain('/auth/confirm?token_hash={{ .TokenHash }}&amp;type=recovery"')
    expect(byFile['reset-password.html']).toContain('{{ .Token }}')
  })
})

describe('task notification emails', () => {
  const hostile = { ...SAMPLE_ISSUE, title: '<img src=x onerror=alert(1)> Rack', projectId: 'p 1/2' }

  it('escapes titles and comments, and links to the task', () => {
    const e = issueMentionedEmail({ issue: hostile, actor: 'Dana <b>W</b>', comment: '<a href="javascript:x">hi</a>\nline two' })
    expect(e.html).not.toContain('<img src=x')
    expect(e.html).not.toContain('<b>W</b>')
    expect(e.html).not.toContain('href="javascript')
    expect(e.html).toContain('line two')
    expect(e.html).toContain(issueUrl(hostile))
    expect(issueUrl(hostile)).toBe('https://beta.divprojecthub.com/projects/p%201%2F2/tasks/i-0042')
    for (const u of urls(e.html)) expect(u.startsWith(APP_ORIGIN)).toBe(true)
  })

  it('writes clear subjects', () => {
    expect(issueAssignedEmail({ issue: SAMPLE_ISSUE, actor: 'Marcus Bell' }).subject).toBe('Assigned to you: FOH rack power not on a dedicated circuit')
    expect(issueMentionedEmail({ issue: SAMPLE_ISSUE, actor: 'Dana Whitfield', comment: 'x' }).subject).toBe('Dana Whitfield mentioned you: FOH rack power not on a dedicated circuit')
    expect(issueStatusChangedEmail({ issue: SAMPLE_ISSUE, actor: 'Wes', from: 'In Progress' }).subject).toBe('Now Waiting on Info: FOH rack power not on a dedicated circuit')
    expect(issueClosedEmail({ issue: { ...SAMPLE_ISSUE, status: 'Complete' }, actor: 'Jordan' }).subject).toBe('Closed: FOH rack power not on a dedicated circuit')
    expect(issueClosedEmail({ issue: { ...SAMPLE_ISSUE, status: 'Cancelled' }, actor: 'Jordan' }).subject).toBe('Cancelled: FOH rack power not on a dedicated circuit')
  })

  it('has a plain text version with the link and no HTML', () => {
    const e = issueStatusChangedEmail({ issue: SAMPLE_ISSUE, actor: 'Wes Harlan', from: 'In Progress', note: 'Waiting on the EC.' })
    expect(e.text).toContain('Status: In Progress to Waiting on Info')
    expect(e.text).toContain('Note from Wes Harlan: Waiting on the EC.')
    expect(e.text).toContain(`Open task: ${issueUrl(SAMPLE_ISSUE)}`)
    expect(e.text).not.toMatch(/<[a-z]/i)
  })

  it('leaves out empty details', () => {
    const e = issueAssignedEmail({ issue: { ...SAMPLE_ISSUE, due: null, nextStep: '' }, actor: 'Marcus' })
    expect(e.html).not.toContain('>Due<')
    expect(e.html).not.toContain('>Next step<')
    expect(e.text).not.toContain('Due:')
  })
})
