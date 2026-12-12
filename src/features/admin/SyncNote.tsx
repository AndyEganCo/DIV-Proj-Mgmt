import { formatDistanceToNow } from 'date-fns'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

/** Mock "synced from" banner. Looks like the real Entra and D365 integrations will. */
export function SyncNote({ source, detail, onSync }: { source: string; detail: string; onSync: () => Promise<{ count: number; at: string }> }) {
  const [last, setLast] = useState(() => new Date(Date.now() - 1000 * 60 * 47).toISOString())
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-div-blue/30 bg-div-blue/5 px-4 py-3 text-sm sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        <span className="size-2 shrink-0 -translate-y-px rounded-full bg-div-capri" aria-hidden />
        <div className="min-w-0 flex-1">
          <span className="font-semibold">Synced from {source}</span>
          <span className="text-muted-foreground">
            {' '}
            {formatDistanceToNow(new Date(last), { addSuffix: true })}. {detail}
          </span>
        </div>
      </div>
      <Button
        className="self-start sm:self-auto"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            const r = await onSync()
            setLast(r.at)
          } finally {
            setBusy(false)
          }
        }}
      >
        <RefreshCw className={busy ? 'animate-spin' : undefined} /> {busy ? 'Syncing' : 'Sync now'}
      </Button>
    </div>
  )
}
