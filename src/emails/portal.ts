import { APP_ORIGIN, button, details, emailLayout, eyebrow, heading, linkFallback, paragraph, quote } from './layout.ts'

/**
 * The invite email for someone outside Diversified (a client or an invited contractor). It carries
 * no sign in link or code: the person opens the hub, enters this email address and gets a one time
 * code, so a forwarded or scanned invite gives nobody access.
 *
 * Everything people typed is escaped here. Callers pass plain values.
 */

export interface PortalInviteEmailData {
  /** Who sent it, such as "Marcus Bell" */
  inviter: string
  /** As people say it, such as "HOWATLAN-0020648 The Village Phase 2" */
  projectLabel: string
  audience: 'client' | 'contractor'
  /** The invited person's email, which they sign in with */
  email: string
  /** Optional note from the inviter */
  note?: string | null
}

export interface RenderedPortalEmail {
  subject: string
  html: string
  text: string
}

export const PORTAL_URL = `${APP_ORIGIN}/portal`

/** The invite link fills in the invited address on the portal sign in page. */
export const portalSignInUrl = (email: string) => `${PORTAL_URL}?email=${encodeURIComponent(email)}`

export function portalInviteEmail(p: PortalInviteEmailData): RenderedPortalEmail {
  const url = portalSignInUrl(p.email)
  const what =
    p.audience === 'client'
      ? 'the items, updates and messages your Diversified team shares with you'
      : 'the work assigned to your company, with updates and messages from the Diversified team'
  const subject = `${p.inviter} invited you to ${p.projectLabel}`
  const html = emailLayout({
    title: subject,
    preheader: `See ${what}.`,
    body: [
      eyebrow(p.projectLabel),
      heading(`${p.inviter} invited you to the project hub`),
      paragraph(`You can now see ${what}.`),
      p.note ? quote(p.note, p.inviter) : '',
      details([
        ['Project', p.projectLabel],
        ['Sign in with', p.email],
      ]),
      paragraph('Open the hub and press Email me a code. We send a 6 digit code to this address. There is no password to set.'),
      button('Open the project hub', url),
      linkFallback(url),
    ]
      .filter(Boolean)
      .join('\n'),
    reason: `You got this email because ${p.inviter} at Diversified gave ${p.email} access to this project. If you did not expect it, you can ignore it.`,
  })
  const text = [
    `${p.inviter} invited you to the project hub`,
    p.projectLabel,
    '',
    `You can now see ${what}.`,
    ...(p.note ? ['', `"${p.note}"`, ''] : []),
    `Sign in with: ${p.email}`,
    'Open the hub and press Email me a code. We send a 6 digit code to this address. There is no password to set.',
    '',
    `Open the project hub: ${url}`,
    '',
    `You got this email because ${p.inviter} at Diversified gave ${p.email} access to this project. If you did not expect it, you can ignore it.`,
    'Diversified Project Hub, beta.divprojecthub.com',
  ].join('\n')
  return { subject, html, text }
}
