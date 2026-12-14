import type { DigestJob } from './digest.ts'
import type { IssueEmailData } from './notifications.ts'

/** Fictional sample data for previews and tests. */
export const SAMPLE_ISSUE: IssueEmailData = {
  projectId: 'p-1042',
  projectLabel: 'HOWATLAN-0020648 The Village Phase 2',
  issueId: 'i-0042',
  key: '#42',
  title: 'FOH rack power not on a dedicated circuit',
  status: 'Waiting on Info',
  priority: 'High',
  due: 'Thu, Dec 18',
  assignee: 'Jordan Pike',
  owner: 'Marcus Bell',
  nextStep: 'EC to confirm a 20A dedicated circuit at FOH before rack install',
}

export const SAMPLE_DIGEST: DigestJob = {
  id: 1,
  to: 'jordan.pike@onediversified.com',
  toName: 'Jordan Pike',
  date: '2026-12-15',
  total: 5,
  items: [
    {
      kind: 'replied',
      title: 'Marcus Bell replied to your update',
      body: '#42 FOH rack power not on a dedicated circuit',
      detail: 'EC says Thursday. I will walk it with them.',
      context: 'HOWATLAN-0020648 The Village Phase 2',
      link: '/projects/p-1042/issues/i-0042',
    },
    {
      kind: 'mentioned',
      title: 'Dana Whitfield mentioned you',
      body: '#45 DSP file for the chapel needs the new mic list',
      detail: '@Jordan Pike can you take this before IFC?',
      context: 'HOWATLAN-0020648 The Village Phase 2',
      link: '/projects/p-1042/issues/i-0045',
    },
    {
      kind: 'booked',
      title: 'Dana Whitfield booked you',
      body: 'CD DI',
      detail: 'Jan 5 to Jan 16',
      context: 'HOWATLAN-0020511 Riverside Community Chapel',
      link: '/schedule?assignment=as-1',
    },
    {
      kind: 'status',
      title: 'Wes Harlan moved an issue to In Progress',
      body: '#12 Rack 3 patch panel labels',
      context: 'HOWATLAN-0020511 Riverside Community Chapel',
      link: '/projects/p-0511/issues/i-0012',
    },
  ],
}
