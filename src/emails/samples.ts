import type { IssueEmailData } from './notifications.ts'

/** Fictional sample data for previews and tests. */
export const SAMPLE_ISSUE: IssueEmailData = {
  projectId: 'p-1042',
  projectLabel: 'HOWATLAN-0020648 The Village Phase 2',
  issueId: 'i-0042',
  key: 'T-0042',
  title: 'FOH rack power not on a dedicated circuit',
  status: 'Waiting on Info',
  priority: 'High',
  due: 'Thu, Dec 18',
  assignee: 'Jordan Pike',
  owner: 'Marcus Bell',
  nextStep: 'EC to confirm a 20A dedicated circuit at FOH before rack install',
}
