/**
 * Branded email building blocks for Diversified Project Hub.
 *
 * Email HTML is its own world: Outlook for Windows renders with Word, Gmail strips <style> in some
 * views, phones zoom and dark mode recolors. So every block here is a table with inline styles,
 * the button has a VML version for Outlook, and the dark mode rules are progressive (Apple Mail,
 * Outlook.com and new Outlook honor them; the rest keep the light design, which still reads well).
 *
 * This module has no imports on purpose: the same file runs in the app, in tests, in the build
 * script that writes the Supabase Auth templates, and later in a Supabase Edge Function (Deno).
 */

export const EMAIL_BRAND = {
  navy: '#141A55',
  midnight: '#0F1230',
  blue: '#00ABFA',
  cobalt: '#0046D0',
  blueDeep: '#0762C8',
  // Neutral gray, not blue gray: Outlook dark mode turns tinted light grays purple
  page: '#F4F5F7',
  card: '#FFFFFF',
  border: '#E1E5EE',
  text: '#2B3148',
  muted: '#5F6680',
  faint: '#8A90A6',
  tile: '#F4F6FB',
} as const

/** Every link in an email points here. Beta only for now. */
export const APP_ORIGIN = 'https://beta.divprojmgmt.com'
export const LOGO_URL = `${APP_ORIGIN}/email/diversified-logo-white@2x.png`

const FONT_BODY = "Inter, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
const FONT_HEAD = "Montserrat, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** Escape any text that came from people (titles, names, comments) before it goes into HTML. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c])

/**
 * A piece of HTML that is already safe. Plain strings passed to the blocks are escaped;
 * wrap markup you built yourself (or a Supabase {{ .Token }} placeholder) in raw().
 */
export interface Raw {
  __html: string
}
export const raw = (html: string): Raw => ({ __html: html })
export type Content = string | Raw
const html = (c: Content) => (typeof c === 'string' ? esc(c) : c.__html)

/** Only http(s) links into the app, so a bad value can never become a javascript: link. */
export function safeHref(href: string): string {
  if (href.startsWith('{{')) return href // Supabase template placeholder, filled in by Supabase
  if (!/^https:\/\//i.test(href)) throw new Error(`Email links must be https: ${href}`)
  return esc(href)
}

// ---------------------------------------------------------------- blocks

export function heading(text: Content): string {
  return `<h1 class="em-head" style="margin:0 0 12px;font-family:${FONT_HEAD};font-size:22px;line-height:30px;font-weight:700;color:${EMAIL_BRAND.navy};">${html(text)}</h1>`
}

/** Small line above the heading, such as the project. */
export function eyebrow(text: Content): string {
  return `<p class="em-muted" style="margin:0 0 8px;font-family:${FONT_BODY};font-size:13px;line-height:18px;font-weight:600;color:${EMAIL_BRAND.muted};">${html(text)}</p>`
}

export function paragraph(text: Content, opts: { muted?: boolean; small?: boolean } = {}): string {
  const size = opts.small ? '13px' : '15px'
  const line = opts.small ? '20px' : '24px'
  const color = opts.muted ? EMAIL_BRAND.muted : EMAIL_BRAND.text
  return `<p class="${opts.muted ? 'em-muted' : 'em-text'}" style="margin:0 0 16px;font-family:${FONT_BODY};font-size:${size};line-height:${line};color:${color};">${html(text)}</p>`
}

/**
 * The one gradient: a pill button in the Circle D gradient. Outlook for Windows gets a VML
 * rounded rectangle with the same gradient; everything else gets CSS with a solid fallback.
 */
export function button(label: string, href: string): string {
  const url = safeHref(href)
  const text = esc(label)
  const width = Math.max(150, Math.round(label.length * 9 + 56))
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
<tr><td>
<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:46px;v-text-anchor:middle;width:${width}px;" arcsize="50%" stroke="f" fillcolor="${EMAIL_BRAND.blueDeep}">
<v:fill type="gradient" color="${EMAIL_BRAND.cobalt}" color2="${EMAIL_BRAND.blue}" angle="90" />
<w:anchorlock/>
<center style="color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:15px;font-weight:bold;">${text}</center>
</v:roundrect>
<![endif]-->
<!--[if !mso]><!-->
<a href="${url}" target="_blank" class="em-btn" style="display:inline-block;padding:13px 28px;border-radius:999px;background-color:${EMAIL_BRAND.blueDeep};background-image:linear-gradient(90deg,${EMAIL_BRAND.blue} 0%,${EMAIL_BRAND.cobalt} 100%);font-family:${FONT_BODY};font-size:15px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;mso-hide:all;">${text}</a>
<!--<![endif]-->
</td></tr>
</table>`
}

/** A one time code in a quiet tile, easy to read and to select on a phone. */
export function codeBox(code: Content): string {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border-collapse:separate;">
<tr><td class="em-tile em-head" style="padding:14px 22px;border:1px solid ${EMAIL_BRAND.border};border-radius:8px;background-color:${EMAIL_BRAND.tile};font-family:${FONT_BODY};font-size:28px;line-height:34px;font-weight:700;letter-spacing:6px;color:${EMAIL_BRAND.navy};">${html(code)}</td></tr>
</table>`
}

/** Label and value rows, such as Priority, Due, Owner. */
export function details(rows: [label: string, value: Content][]): string {
  const shown = rows.filter(([, v]) => (typeof v === 'string' ? v.trim() !== '' : v.__html !== ''))
  if (!shown.length) return ''
  const trs = shown
    .map(
      ([label, value], i) =>
        `<tr><td class="em-muted em-rule" style="padding:9px 16px 9px 0;${i ? `border-top:1px solid ${EMAIL_BRAND.border};` : ''}font-family:${FONT_BODY};font-size:13px;line-height:20px;color:${EMAIL_BRAND.muted};white-space:nowrap;vertical-align:top;width:96px;">${esc(label)}</td><td class="em-text em-rule" style="padding:9px 0;${i ? `border-top:1px solid ${EMAIL_BRAND.border};` : ''}font-family:${FONT_BODY};font-size:14px;line-height:20px;color:${EMAIL_BRAND.text};vertical-align:top;">${html(value)}</td></tr>`,
    )
    .join('\n')
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 20px;">\n${trs}\n</table>`
}

/** A quoted comment, with a thin blue rule on the left. */
export function quote(text: string, by?: string): string {
  const lines = esc(text).replace(/\r?\n/g, '<br>')
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 20px;">
<tr><td class="em-quote" style="padding:12px 16px;border-left:3px solid ${EMAIL_BRAND.blue};background-color:${EMAIL_BRAND.tile};font-family:${FONT_BODY};font-size:14px;line-height:22px;color:${EMAIL_BRAND.text};"><span class="em-text">${lines}</span>${by ? `<br><span class="em-muted" style="font-size:12px;line-height:20px;color:${EMAIL_BRAND.muted};">${esc(by)}</span>` : ''}</td></tr>
</table>`
}

/** "Button not working?" with the raw link, for clients that break buttons. */
export function linkFallback(href: string): string {
  const url = safeHref(href)
  return `<p class="em-muted" style="margin:0 0 16px;font-family:${FONT_BODY};font-size:12px;line-height:18px;color:${EMAIL_BRAND.muted};">If the button does not work, copy this link into your browser:<br><a href="${url}" target="_blank" class="em-link" style="color:${EMAIL_BRAND.blueDeep};text-decoration:underline;word-break:break-all;">${url}</a></p>`
}

export function divider(): string {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0 20px;"><tr><td class="em-rule" style="border-top:1px solid ${EMAIL_BRAND.border};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table>`
}

// ---------------------------------------------------------------- page

export interface LayoutInput {
  /** The <title>, also what some clients show in a tab. */
  title: string
  /** Hidden preview text that inbox lists show after the subject. */
  preheader: string
  /** Blocks built with the helpers above. */
  body: string
  /** Why the person got this email. One short sentence. */
  reason: Content
}

// Outlook (new Mac, web and Windows) repaints colors in dark mode by its own rules, which turns
// navy into purple. It leaves background images alone, so every dark surface is also set as a
// one color gradient: what we pick is what people see.
const solid = (c: string) => `background-color: ${c} !important; background-image: linear-gradient(${c}, ${c}) !important;`
const DARK_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .em-page { ${solid(EMAIL_BRAND.midnight)} }
  .em-card { ${solid('#161B45')} border-color: #2A3168 !important; }
  .em-head { color: #FFFFFF !important; }
  .em-text { color: #DDE1F2 !important; }
  .em-muted { color: #A3A9C8 !important; }
  .em-tile { ${solid('#1E2457')} border-color: #2A3168 !important; }
  .em-rule { border-color: #2A3168 !important; }
  .em-link { color: #5CC8FF !important; }
  .em-quote { ${solid('#1E2457')} }
}
[data-ogsc] .em-head { color: #FFFFFF !important; }
[data-ogsc] .em-text { color: #DDE1F2 !important; }
[data-ogsc] .em-muted { color: #A3A9C8 !important; }
[data-ogsb] .em-page { ${solid(EMAIL_BRAND.midnight)} }
[data-ogsb] .em-card { ${solid('#161B45')} }
[data-ogsb] .em-tile, [data-ogsb] .em-quote { ${solid('#1E2457')} }
[data-ogsc] .em-link { color: #5CC8FF !important; }
`

const BASE_CSS = `
body { margin: 0 !important; padding: 0 !important; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
@media only screen and (max-width: 620px) {
  .em-wrap { padding: 0 !important; }
  .em-card { border-radius: 0 !important; border-left: 0 !important; border-right: 0 !important; }
  .em-pad { padding: 24px 20px !important; }
  .em-bar { padding: 16px 20px !important; }
  .em-foot { padding: 20px 20px 32px !important; }
}
`

/** The whole email: navy top bar with the logo, a white card, and a quiet footer. */
export function emailLayout({ title, preheader, body, reason }: LayoutInput): string {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>table, td, p, a, h1, span { font-family: 'Segoe UI', Arial, sans-serif !important; }</style>
<![endif]-->
<style>${BASE_CSS}${DARK_CSS}</style>
</head>
<body class="em-page" style="margin:0;padding:0;background-color:${EMAIL_BRAND.page};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${EMAIL_BRAND.page};opacity:0;">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" class="em-page" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="${EMAIL_BRAND.page}" style="background-color:${EMAIL_BRAND.page};">
<tr><td class="em-wrap" align="center" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" class="em-card" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="${EMAIL_BRAND.card}" style="max-width:600px;background-color:${EMAIL_BRAND.card};border:1px solid ${EMAIL_BRAND.border};border-radius:10px;border-collapse:separate;overflow:hidden;">
<tr><td class="em-bar" bgcolor="${EMAIL_BRAND.navy}" style="padding:18px 32px;background-color:${EMAIL_BRAND.navy};background-image:linear-gradient(${EMAIL_BRAND.navy},${EMAIL_BRAND.navy});border-radius:10px 10px 0 0;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;"><a href="${APP_ORIGIN}" target="_blank" style="text-decoration:none;color:#ffffff;"><img src="${LOGO_URL}" width="146" height="30" alt="diversified" style="display:block;width:146px;height:30px;border:0;font-family:${FONT_HEAD};font-size:20px;line-height:30px;font-weight:700;color:#ffffff;"></a></td>
<td style="vertical-align:middle;padding-left:12px;"><span style="display:inline-block;padding-left:12px;border-left:1px solid #3A417A;font-family:${FONT_BODY};font-size:13px;line-height:20px;font-weight:500;color:#C4C9E8;white-space:nowrap;">Project Hub</span></td>
</tr></table>
</td></tr>
<tr><td class="em-pad" style="padding:32px 32px 16px;">
${body}
</td></tr>
</table>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;">
<tr><td class="em-foot" style="padding:20px 32px 8px;font-family:${FONT_BODY};font-size:12px;line-height:18px;color:${EMAIL_BRAND.faint};">
<p class="em-muted" style="margin:0 0 6px;color:${EMAIL_BRAND.faint};">${html(reason)}</p>
<p class="em-muted" style="margin:0;color:${EMAIL_BRAND.faint};">Diversified Project Hub &middot; <a href="${APP_ORIGIN}" target="_blank" class="em-link" style="color:${EMAIL_BRAND.faint};text-decoration:underline;">beta.divprojmgmt.com</a></p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`
}
