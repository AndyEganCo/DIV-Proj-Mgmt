import { MessageSquare, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { sortFeatureRequests, userName, type FeatureSort } from '@/data/api'
import type { FeatureRequestStatus } from '@/data/types'
import { timeAgo } from '@/features/notifications/events'
import { cn } from '@/lib/utils'
import { useCreateFeatureRequest, useFeatureRequests } from './hooks'
import { FeatureStatusBadge, RequestDialog, VoteControl } from './parts'

type Show = 'active' | 'done' | 'all'
const SHOW: { key: Show; label: string; match: (s: FeatureRequestStatus) => boolean }[] = [
  { key: 'active', label: 'Open', match: (s) => s === 'open' || s === 'planned' || s === 'in_progress' },
  { key: 'done', label: 'Done', match: (s) => s === 'done' },
  { key: 'all', label: 'All', match: () => true },
]
const SORTS: { key: FeatureSort; label: string }[] = [
  { key: 'top', label: 'Top' },
  { key: 'new', label: 'New' },
]

const SORT_KEY = 'div.featureRequests.sort'

function Segmented<K extends string>({ label, items, value, onChange }: { label: string; items: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border p-0.5">
      {items.map((x) => (
        <button
          key={x.key}
          type="button"
          aria-pressed={value === x.key}
          onClick={() => onChange(x.key)}
          className={cn('rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground', value === x.key && 'bg-div-blue/10 text-div-blue-deep dark:text-div-blue')}
        >
          {x.label}
        </button>
      ))}
    </div>
  )
}

/** Staff post ideas for Project Hub and vote them up or down, one vote each. */
export function FeatureRequestsPage() {
  const navigate = useNavigate()
  const { data = [], isLoading, isError } = useFeatureRequests()
  const create = useCreateFeatureRequest()
  const [creating, setCreating] = useState(false)
  const [show, setShow] = useState<Show>('active')
  const [sort, setSortState] = useState<FeatureSort>(() => (localStorage.getItem(SORT_KEY) === 'new' ? 'new' : 'top'))
  const [query, setQuery] = useState('')
  const setSort = (s: FeatureSort) => {
    setSortState(s)
    localStorage.setItem(SORT_KEY, s)
  }

  const match = SHOW.find((x) => x.key === show)!.match
  const q = query.trim().toLowerCase()
  const rows = sortFeatureRequests(
    data.filter((r) => match(r.status) && (!q || r.title.toLowerCase().includes(q) || r.body.toLowerCase().includes(q))),
    sort,
  )

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Feature requests"
        description="Ask for what would help your work. Vote up what you want, down what you don't. Top ideas get built first."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New request
          </Button>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5 sm:px-4">
          <Segmented label="Sort" items={SORTS} value={sort} onChange={setSort} />
          <Segmented label="Show" items={SHOW} value={show} onChange={setShow} />
          <div className="relative ml-auto w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search requests" aria-label="Search requests" className="h-8 pl-8" />
          </div>
        </div>

        {isLoading ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">Loading requests</p>
        ) : isError ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">Could not load requests. Try again in a minute.</p>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            {data.length === 0 ? 'No requests yet. Be the first to ask for something.' : 'Nothing matches.'}
          </div>
        ) : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex gap-2 px-2 py-2.5 sm:gap-3 sm:px-3">
                <VoteControl request={r} />
                <div className="min-w-0 flex-1 py-1">
                  <Link to={`/feature-requests/${r.id}`} className="font-medium text-foreground hover:text-div-blue-deep hover:underline dark:hover:text-div-blue">
                    {r.title}
                  </Link>
                  {r.body && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{r.body}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {r.status !== 'open' && <FeatureStatusBadge status={r.status} />}
                    <span>
                      {r.authorId ? userName(r.authorId) : 'Former staff'}, {timeAgo(r.createdAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/feature-requests/${r.id}`)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                      aria-label={`${r.commentCount} comments`}
                    >
                      <MessageSquare className="size-3.5" /> {r.commentCount}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <RequestDialog
        open={creating}
        onOpenChange={setCreating}
        pending={create.isPending}
        onSubmit={async (v) => {
          const id = await create.mutateAsync(v)
          navigate(`/feature-requests/${id}`)
        }}
      />
    </div>
  )
}
