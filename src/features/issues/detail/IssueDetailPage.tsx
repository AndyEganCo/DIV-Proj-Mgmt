import { featureOn } from '@/app/features'
import { ArrowLeft, MessageSquare, History } from 'lucide-react'
import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router'
import { TRACKER_BASE, useInTracker, useTrackerBase } from '@/features/tracker/base'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { issueNumber, updateIssue, type ProjectSummary } from '@/data/api'
import { formatDate } from '@/lib/dates'
import { IssueChangeOrdersCard } from '@/features/change-orders/IssueChangeOrdersCard'
import { IssuePhotos } from '@/features/issue-photos/IssuePhotos'
import { ClientSignOffCard } from '@/features/portal/ClientSignOffCard'
import { useReadIssueNotices } from '@/features/notifications/hooks'
import { useAction, useContacts, useIssueDetail, useProjectMembers, useUsers, type IssueDetailData } from './hooks'
import { IssueFields } from './IssueFields'
import { IssueHeader } from './IssueHeader'
import { IssueHistory } from './IssueHistory'
import { IssuePeople } from './IssuePeople'
import { IssueUpdates } from './IssueUpdates'
import { useIssueRights } from '@/features/issue-form/hooks'
import { ViewOnlyNote } from '../ViewOnlyNote'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

function Description({ detail }: { detail: IssueDetailData }) {
  const { issue } = detail
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(issue.description)
  const update = useAction(updateIssue)
  return (
    <Card className="gap-3 rounded-3xl">
      <CardHeader className="flex items-center justify-between">
        <CardTitle className="font-display">Description</CardTitle>
        {!editing && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(issue.description)
              setEditing(true)
            }}
          >
            Edit
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {editing ? (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              update.mutate([issue.id, { description: draft.trim() }], { onSuccess: () => setEditing(false) })
            }}
          >
            <Textarea aria-label="Description" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-28" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="solid" size="sm">
                Save
              </Button>
            </div>
          </form>
        ) : issue.description ? (
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{issue.description}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No description.</p>
        )}
      </CardContent>
    </Card>
  )
}

function IssueDetail({ detail, project }: { detail: IssueDetailData; project?: ProjectSummary }) {
  const { issue } = detail
  const { data: members = [] } = useProjectMembers(issue.projectId)
  const { data: users = [] } = useUsers()
  const { data: contacts = [] } = useContacts()
  const team = members
    .filter((m) => m.role !== 'client')
    .map((m) => m.user)
    .filter((u, i, all) => all.findIndex((x) => x.id === u.id) === i)
    .sort((a, b) => a.name.localeCompare(b.name))
  const label = `${project?.code ?? ''} ${issueNumber(issue.seq)}`.trim()
  const creator = users.find((u) => u.id === issue.createdById)
  const inTracker = useInTracker()
  // Staff off the team see everything but change nothing: the database refuses it too
  // An assignee or responsible person off the team works this issue only: fields and updates, not people or photos
  const { data: rights = { project: true, issue: true } } = useIssueRights(issue.id)
  const viewOnly = !rights.issue
  const projectOnly = !rights.project

  return (
    <div className="grid gap-6">
      <Link
        to={inTracker ? `${TRACKER_BASE}?project=${issue.projectId}` : `/projects/${projectRefOf(issue.projectId)}/tasks`}
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-link hover:underline"
      >
        <ArrowLeft className="size-4" /> All tasks on this project
      </Link>

      {viewOnly && <ViewOnlyNote />}

      <fieldset disabled={viewOnly} className="contents">
        <IssueHeader detail={detail} label={label} team={team} users={users} />
      </fieldset>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid min-w-0 content-start gap-6">
          <fieldset disabled={viewOnly} className="contents">
            <Description detail={detail} />
          </fieldset>
          <fieldset disabled={projectOnly} className="contents">
            {featureOn('issuePhotos') && <IssuePhotos issueId={issue.id} />}
          </fieldset>
          <Card className="gap-4 rounded-3xl">
            <Tabs defaultValue="updates">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="font-display">Activity</CardTitle>
                <TabsList>
                  <TabsTrigger value="updates">
                    <MessageSquare /> Updates <span className="text-xs text-muted-foreground">{detail.comments.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="history">
                    <History /> History
                  </TabsTrigger>
                </TabsList>
              </CardHeader>
              <CardContent className="pt-2">
                <TabsContent value="updates">
                  <fieldset disabled={viewOnly} className="contents">
                    <IssueUpdates issueId={issue.id} comments={detail.comments} team={team} users={users} contacts={contacts} clientVisible={issue.clientVisible} />
                  </fieldset>
                </TabsContent>
                <TabsContent value="history">
                  <IssueHistory issueId={issue.id} users={users} contacts={contacts} />
                </TabsContent>
              </CardContent>
            </Tabs>
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-6">
          {featureOn('portal') && <ClientSignOffCard issue={issue} />}
          <fieldset disabled={viewOnly} className="contents">
            <IssueFields detail={detail} team={team} users={users} />
          </fieldset>
          <fieldset disabled={projectOnly} className="contents">
            <IssuePeople detail={detail} team={team} users={users} contacts={contacts} />
          </fieldset>
          {!inTracker && featureOn('changeOrders') && <IssueChangeOrdersCard issue={issue} />}
          {!inTracker && featureOn('plans') && (
            <Link to={`/projects/${projectRefOf(issue.projectId)}/plans?pin=${issue.id}`} className="px-2 text-sm font-medium text-link hover:underline">
              Show on the floor plan
            </Link>
          )}
          <p className="px-2 text-xs text-muted-foreground">
            Logged by {creator?.name ?? 'Unknown'} on {formatDate(issue.createdAt.slice(0, 10))}.
          </p>
        </div>
      </div>
    </div>
  )
}

/** /projects/:projectId/tasks/:issueId */
export function IssueDetailPage() {
  const { issueId } = useParams()
  const projectId = useProjectId()
  const base = useTrackerBase()
  const ctx = useOutletContext<{ project?: ProjectSummary } | undefined>()
  const { data, isLoading } = useIssueDetail(issueId)
  // Opening the issue reads its notices, so the bell and the morning digest skip them
  useReadIssueNotices(issueId, !!data && featureOn('notifications'))

  if (isLoading)
    return (
      <div className="grid gap-6">
        <Skeleton className="h-48 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
    )
  if (!data || data.issue.projectId !== projectId)
    return (
      <Card className="rounded-3xl border-dashed">
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <h2 className="font-display text-lg font-bold">Task not found</h2>
          <p className="max-w-sm text-sm text-muted-foreground">It may have been moved to another project, or the link is wrong.</p>
          <Button variant="outline" asChild>
            <Link to={base ? `${base}?project=${projectId}` : `/projects/${projectRefOf(projectId)}/tasks`}>Back to tasks</Link>
          </Button>
        </CardContent>
      </Card>
    )
  return <IssueDetail detail={data} project={ctx?.project} />
}
