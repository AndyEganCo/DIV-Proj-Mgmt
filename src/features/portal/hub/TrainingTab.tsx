import { BookOpen, Clock, FileText, Play } from 'lucide-react'
import { useState } from 'react'
import { DivMark } from '@/components/DivMark'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import type { PortalResourceView } from '@/data/api'
import { usePortalResources } from '../hooks'
import { Empty, Section, shortDate, Tag } from './parts'

function VideoTile({ r, onOpen }: { r: PortalResourceView; onOpen: () => void }) {
  const ready = !!r.sharedAt
  return (
    <li>
      <button
        onClick={onOpen}
        disabled={!ready}
        className="group block w-full text-left focus-visible:outline-none disabled:cursor-default"
        aria-label={ready ? `Play ${r.title}` : `${r.title}, recorded at training`}
      >
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-div-navy dark:bg-white/5">
          <DivMark className="absolute top-3 left-3 size-5 opacity-60" />
          <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">{r.length} min</span>
          {ready ? (
            <span className="flex size-11 items-center justify-center rounded-full bg-white/15 text-white transition group-hover:bg-div-blue group-focus-visible:ring-[3px] group-focus-visible:ring-ring/60">
              <Play className="ml-0.5 size-5" />
            </span>
          ) : (
            <span className="px-4 text-center text-xs text-white/70">Recorded at your training</span>
          )}
        </div>
        <div className="mt-2 text-sm font-medium group-enabled:group-hover:text-link">{r.title}</div>
        <div className="text-xs text-muted-foreground">
          {r.system}
          {r.sharedAt && `, added ${shortDate(r.sharedAt)}`}
        </div>
      </button>
    </li>
  )
}

/** Training videos and the documents the owner keeps after turnover. */
export function TrainingTab({ projectId }: { projectId: string }) {
  const { data, isLoading } = usePortalResources(projectId)
  const [playing, setPlaying] = useState<PortalResourceView | null>(null)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-xl" />
  const videos = data.filter((r) => r.kind === 'video')
  const docs = data.filter((r) => r.kind !== 'video')
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Training videos" count={videos.length}>
        <p className="-mt-1 text-xs text-muted-foreground">We record every training session so new volunteers and staff can learn the systems any time.</p>
        {videos.length ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {videos.map((r) => (
              <VideoTile key={r.id} r={r} onOpen={() => setPlaying(r)} />
            ))}
          </ul>
        ) : (
          <Empty>Videos are added after each training session.</Empty>
        )}
      </Section>
      <Section title="Guides and manuals" count={docs.length}>
        <ul className="grid gap-2">
          {docs.map((r) => (
            <li key={r.id} className="flex items-start gap-3 rounded-lg border p-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
                {r.kind === 'quick start' ? <BookOpen className="size-4" /> : <FileText className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{r.title}</div>
                <div className="text-xs text-muted-foreground">
                  {r.length} {r.length === 1 ? 'page' : 'pages'}, {r.system}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{r.description}</p>
              </div>
              {r.sharedAt ? <Tag tone="done">Ready</Tag> : <Tag tone="muted">At closeout</Tag>}
            </li>
          ))}
        </ul>
      </Section>
      <Dialog open={!!playing} onOpenChange={(o) => !o && setPlaying(null)}>
        <DialogContent className="max-w-3xl gap-3 p-3 sm:p-4">
          {playing && (
            <>
              <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-lg bg-div-midnight text-white">
                <Play className="size-10 opacity-80" />
                <span className="text-xs text-white/60">Plays from the project's SharePoint video library</span>
              </div>
              <div className="px-1">
                <DialogTitle className="text-sm font-medium">{playing.title}</DialogTitle>
                <DialogDescription className="flex items-center gap-1 text-xs">
                  <Clock className="size-3" /> {playing.length} min. {playing.description}
                </DialogDescription>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
