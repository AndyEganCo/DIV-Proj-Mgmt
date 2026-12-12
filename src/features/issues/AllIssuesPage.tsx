import { PageHeader } from '@/components/PageHeader'
import { IssueList } from './IssueList'

/** /issues: every issue on every project the signed in person is on. */
export function AllIssuesPage() {
  return (
    <div>
      <PageHeader title="All issues" highlight="issues" description="Every issue across your projects. Filters stay in the link, so you can share a view." />
      <IssueList scope={{}} />
    </div>
  )
}
