/** The call to action a message carries, based on where its link goes. */
export function actionLabel(link: string, digest = false) {
  if (digest) return 'Open notifications'
  if (/\/issues\/[^/]+$/.test(link)) return 'Open issue'
  if (link.includes('/documents')) return 'Open document'
  if (link.includes('/shipping')) return 'Open shipping'
  if (link.startsWith('/schedule')) return 'Open people board'
  return 'Open in Project Hub'
}

/** Mock sender. Becomes the real shared mailbox when email goes live. */
export const EMAIL_FROM = 'Diversified Project Hub <projecthub@onediversified.example>'
