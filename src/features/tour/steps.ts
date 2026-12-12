import type { StoryBeat } from '@/data/api'

export interface TourStep {
  title: string
  body: string
  /** Persona to sign in as before showing the step */
  userId: string
  /** Route to open. A function gets the live demo story for links into the data. */
  to: string | ((story: StoryBeat[]) => string)
  /** CSS selector to outline, when it is on screen */
  highlight?: string
}

const beat = (story: StoryBeat[], key: StoryBeat['key'], fallback: string) => story.find((b) => b.key === key)?.to ?? fallback

/** The ten minute pitch, persona by persona. Mirrors docs/demo-script.md. */
export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Start as the PM',
    body: 'You are Marcus Bell, PM on Grace Fellowship. My work shows everything assigned to you across every project, past due first.',
    userId: 'u-marcus-bell',
    to: '/',
  },
  {
    title: 'One page per project',
    body: 'Stage, key dates and numbers come from D365. Files link to the project SharePoint site. Open issues and shipments sit on the same page.',
    userId: 'u-marcus-bell',
    to: '/projects/p-p-1042',
  },
  {
    title: 'An issue on an old drawing',
    body: 'This issue was logged against IFC Rev 1. Rev 2 has since been issued, so the app flags that the drawing it points at is superseded.',
    userId: 'u-marcus-bell',
    to: (s) => beat(s, 'superseded-drawing', '/projects/p-p-1042/documents'),
  },
  {
    title: 'Nobody has to send the email',
    body: 'Every create, assign, update and close queues a Teams message and an email to the right people. With IT approval these go out for real.',
    userId: 'u-marcus-bell',
    to: '/outbox',
    highlight: 'aside a[href="/outbox"]',
  },
  {
    title: 'Now you are the install lead',
    body: 'Wes Harlan sees the late shipment for Grace Fellowship and receives gear by room as it lands. Vendors ship notices get forwarded in and matched to the PO.',
    userId: 'u-wes-harlan',
    to: (s) => beat(s, 'late-shipment', '/projects/p-p-1042/shipping'),
  },
  {
    title: 'Now you are the director',
    body: 'Dana Whitfield books engineers by sprint. The board shows PTO and holidays, and flags anyone booked over 100 percent next sprint.',
    userId: 'u-dana-whitfield',
    to: (s) => beat(s, 'overbooked', '/schedule'),
    highlight: 'aside a[href="/schedule"]',
  },
  {
    title: 'Where it goes from here',
    body: 'Most of the five phase plan is clickable today on demo data. Microsoft sign in, SharePoint, D365 and Teams switch on with IT approval.',
    userId: 'u-andy-egan',
    to: '/about',
  },
]
