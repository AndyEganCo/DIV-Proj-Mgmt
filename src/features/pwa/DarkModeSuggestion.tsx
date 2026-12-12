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
    <div role="status" className="bg-div-hero relative mb-6 flex flex-wrap items-center gap-3 rounded-2xl p-4 pr-12 text-white shadow-sm" data-print="hide">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10">
        <Moon className="size-5 text-div-blue" />
      </span>
      <div className="min-w-48 flex-1">
        <p className="font-display text-sm font-semibold">Try dark mode in the field</p>
        <p className="text-xs text-white/70">Easier to read in a dim rack room, and kinder to your battery.</p>
      </div>
      <Button
        size="sm"
        className="shrink-0 max-sm:ml-13"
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
        className="absolute top-2 right-2 size-9 text-white/70 hover:bg-white/10 hover:text-white"
        aria-label="Not now"
        onClick={() => answer.mutate('dismissed')}
      >
        <X />
      </Button>
    </div>
  )
}
