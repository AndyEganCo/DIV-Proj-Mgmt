import { Moon, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getCurrentUser } from '@/data/api'
import { useTheme } from '@/lib/theme'
import { useAnswerDarkModeSuggestion, useDarkModeSuggestion } from './hooks'

/** One time suggestion for install leads and installers to switch to dark mode. */
export function DarkModeSuggestion() {
  const user = getCurrentUser()!
  const { resolved, setTheme } = useTheme()
  const { data } = useDarkModeSuggestion(user.id)
  const answer = useAnswerDarkModeSuggestion(user.id)
  if (!data?.show || resolved === 'dark') return null

  return (
    <div role="status" className="relative mb-5 flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 pr-12" data-print="hide">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted">
        <Moon className="size-4 text-muted-foreground" />
      </span>
      <div className="min-w-48 flex-1">
        <p className="font-display text-sm font-semibold">Try dark mode in the field</p>
        <p className="text-xs text-muted-foreground">Easier to read in a dim rack room, and easier on the battery.</p>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="shrink-0 max-sm:ml-12"
        onClick={() => {
          setTheme('dark')
          answer.mutate('accepted')
        }}
      >
        Use dark mode
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="absolute top-1.5 right-1.5 size-9 text-muted-foreground"
        aria-label="Not now"
        onClick={() => answer.mutate('dismissed')}
      >
        <X />
      </Button>
    </div>
  )
}
