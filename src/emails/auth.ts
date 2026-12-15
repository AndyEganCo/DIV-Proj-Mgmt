import { APP_ORIGIN, button, codeBox, emailLayout, heading, linkFallback, paragraph, raw } from './layout.ts'

/**
 * Supabase Auth email templates. Paste each one into Supabase > Authentication > Emails
 * (subject and body). The {{ .Name }} placeholders are Go template fields that Supabase fills in.
 * `npm run emails:build` writes them to supabase/templates/.
 *
 * Links go to the app's /auth/confirm page with a token hash instead of Supabase's own
 * {{ .ConfirmationURL }}. Outlook Safe Links opens every link in an email to scan it, which would
 * use up a one time link before the person clicks. The confirm page only signs in when the
 * person presses its button, so a scanner cannot spend the link.
 */
export interface AuthTemplate {
  /** File name in supabase/templates, and the Supabase template it replaces */
  file: string
  supabaseName: string
  subject: string
  html: string
}

const confirmUrl = (type: 'email' | 'invite' | 'email_change' | 'recovery') => `${APP_ORIGIN}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`

function magicLink(): AuthTemplate {
  const url = confirmUrl('email')
  return {
    file: 'magic-link.html',
    supabaseName: 'Magic link',
    subject: 'Sign in to Project Hub',
    html: emailLayout({
      title: 'Sign in to Project Hub',
      preheader: 'Your sign in link and code. They work once and expire within the hour.',
      body: [
        heading('Sign in to Project Hub'),
        paragraph(raw('Use the button below to sign in as <strong>{{ .Email }}</strong>. The link works once and expires within the hour.')),
        button('Sign in', url),
        paragraph('Or enter this code on the sign in page:', { muted: true, small: true }),
        codeBox(raw('{{ .Token }}')),
        linkFallback(url),
        paragraph('If you did not ask to sign in, you can ignore this email. Nobody can get in without this link or code.', { muted: true, small: true }),
      ].join('\n'),
      reason: 'You got this email because someone asked to sign in to Diversified Project Hub with this address.',
    }),
  }
}

function invite(): AuthTemplate {
  const url = confirmUrl('invite')
  return {
    file: 'invite.html',
    supabaseName: 'Invite user',
    subject: 'You have access to Diversified Project Hub',
    html: emailLayout({
      title: 'You have access to Project Hub',
      preheader: 'Accept your invite to see your projects and the tasks assigned to you.',
      body: [
        heading('You have access to Project Hub'),
        paragraph(
          raw(
            'An admin added <strong>{{ .Email }}</strong> to Diversified Project Hub, where project teams track tasks, owners and due dates in one place.',
          ),
        ),
        paragraph('Accept the invite to sign in. You can then set a password, or keep signing in with an emailed link.'),
        button('Accept invite', url),
        linkFallback(url),
        paragraph(
          raw(
            `If the link has expired, go to <a href="${APP_ORIGIN}" target="_blank" class="em-link" style="color:#141A55;text-decoration:underline;">beta.divprojecthub.com</a> and sign in with this address.`,
          ),
          { muted: true, small: true },
        ),
      ].join('\n'),
      reason: 'You got this email because a Project Hub admin gave this address access.',
    }),
  }
}

function emailChange(): AuthTemplate {
  const url = confirmUrl('email_change')
  return {
    file: 'email-change.html',
    supabaseName: 'Change email address',
    subject: 'Confirm your new Project Hub email',
    html: emailLayout({
      title: 'Confirm your new email address',
      preheader: 'Confirm the new email address for your Project Hub account.',
      body: [
        heading('Confirm your new email address'),
        paragraph(raw('Confirm <strong>{{ .NewEmail }}</strong> as the sign in email for your Project Hub account. Until you do, you keep signing in with {{ .Email }}.')),
        button('Confirm email address', url),
        linkFallback(url),
        paragraph('If you did not ask for this change, do not press the button, and tell your Project Hub admin.', { muted: true, small: true }),
      ].join('\n'),
      reason: 'You got this email because someone asked to change the email address on a Diversified Project Hub account.',
    }),
  }
}

function resetPassword(): AuthTemplate {
  const url = confirmUrl('recovery')
  return {
    file: 'reset-password.html',
    supabaseName: 'Reset password',
    subject: 'Set your Project Hub password',
    html: emailLayout({
      title: 'Set your Project Hub password',
      preheader: 'Your link and code to set a new password. They work once and expire within the hour.',
      body: [
        heading('Set your password'),
        paragraph(raw('Use the button below to choose a new password for <strong>{{ .Email }}</strong>. The link works once and expires within the hour.')),
        button('Set password', url),
        paragraph('Or enter this code on the Set or reset password page:', { muted: true, small: true }),
        codeBox(raw('{{ .Token }}')),
        linkFallback(url),
        paragraph('If you did not ask for this, you can ignore this email. Your password stays the same, and nobody can change it without this link or code.', {
          muted: true,
          small: true,
        }),
      ].join('\n'),
      reason: 'You got this email because someone asked to set or reset the Diversified Project Hub password for this address.',
    }),
  }
}

function reauthentication(): AuthTemplate {
  return {
    file: 'reauthentication.html',
    supabaseName: 'Reauthentication',
    subject: 'Your Project Hub verification code',
    html: emailLayout({
      title: 'Your verification code',
      preheader: 'Enter this code in Project Hub to confirm it is you.',
      body: [
        heading('Confirm it is you'),
        paragraph('Enter this code in Project Hub to continue. It works once and expires within the hour.'),
        codeBox(raw('{{ .Token }}')),
        paragraph('If you did not ask for a code, someone may know your sign in email. You can ignore this email; they cannot use it without the code.', {
          muted: true,
          small: true,
        }),
      ].join('\n'),
      reason: 'You got this email because Project Hub asked to confirm your identity before a sensitive change.',
    }),
  }
}

/**
 * Self sign up is off, so Supabase should never send this. It is branded anyway, so a stray one
 * still looks like ours and carries a code, never Supabase's default text.
 */
function confirmSignup(): AuthTemplate {
  const url = confirmUrl('email')
  return {
    file: 'confirm-signup.html',
    supabaseName: 'Confirm sign up',
    subject: 'Confirm your Project Hub email',
    html: emailLayout({
      title: 'Confirm your email address',
      preheader: 'Confirm this address to finish signing in to Project Hub.',
      body: [
        heading('Confirm your email address'),
        paragraph(raw('Confirm <strong>{{ .Email }}</strong> to finish signing in to Diversified Project Hub. The link works once and expires within the hour.')),
        button('Confirm email address', url),
        paragraph('Or enter this code on the sign in page:', { muted: true, small: true }),
        codeBox(raw('{{ .Token }}')),
        linkFallback(url),
        paragraph('If you did not ask for this, you can ignore this email. Nobody can get in without this link or code.', { muted: true, small: true }),
      ].join('\n'),
      reason: 'You got this email because someone asked to use this address with Diversified Project Hub.',
    }),
  }
}

export const AUTH_TEMPLATES: AuthTemplate[] = [magicLink(), invite(), emailChange(), resetPassword(), reauthentication(), confirmSignup()]
