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
    body: 'You are Marcus Bell, PM on Grace Fellowship. My work shows what is assigned to you across every project, past due first. No spreadsheet to open.',
    userId: 'u-marcus-bell',
    to: '/home',
  },
  {
    title: 'One page per project',
    body: 'Stage and key dates come from D365. Issues, punch, checklists, documents and shipping sit in tabs on the same page. Files link to the project SharePoint site.',
    userId: 'u-marcus-bell',
    to: '/projects/p-p-1042',
  },
  {
    title: 'An issue on an old drawing',
    body: 'This issue was logged against IFC Rev 1. Rev 2 has since been issued, so the issue warns that its drawing is superseded and links to the current set.',
    userId: 'u-marcus-bell',
    to: (s) => beat(s, 'superseded-drawing', '/projects/p-p-1042/documents'),
    highlight: '#f-rev',
  },
  {
    title: 'The weekly meeting builds itself',
    body: 'Past due first, then flagged items by activity area. Export to Excel or PDF, or send the team digest.',
    userId: 'u-marcus-bell',
    to: '/projects/p-p-1042/meeting',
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
    body: 'Wes Harlan sees two Grace Fellowship POs that will miss their needed by date, and receives gear by room as it lands. Ship notices get forwarded in and matched to the PO.',
    userId: 'u-wes-harlan',
    to: (s) => beat(s, 'late-shipment', '/projects/p-p-1042/shipping'),
  },
  {
    title: 'Now you are the director',
    body: 'Dana Whitfield sees load by sprint for every engineer. Jordan Pike is booked at 150 percent next sprint, so Dana can move work before it starts.',
    userId: 'u-dana-whitfield',
    to: (s) => beat(s, 'overbooked', '/schedule/capacity'),
  },
  {
    title: 'Every project at a glance',
    body: 'The leadership view rolls up health from past due issues and late shipments, by region, with engineering load for the sprint.',
    userId: 'u-dana-whitfield',
    to: '/dashboard',
  },
  {
    title: 'What the client sees',
    body: 'Renee Ellison, owner rep at Grace Fellowship, sees only what the team shares and signs off on finished items. No more emailed punch lists.',
    userId: 'u-renee-ellison',
    to: '/portal',
  },
  {
    title: 'Where it goes from here',
    body: 'Most of the five phase plan is clickable today on demo data. Microsoft sign in, SharePoint, D365 and Teams switch on with IT approval.',
    userId: 'u-andy-egan',
    to: '/about',
  },
]
