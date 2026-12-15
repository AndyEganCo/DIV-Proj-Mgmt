import { LogOut, Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Link, Outlet } from 'react-router'
import { BetaBadge } from '@/components/BetaBadge'
import { DivLogo, DivMark } from '@/components/DivMark'
import { Button } from '@/components/ui/button'
import { cloudSignOut, getCloudState, subscribeCloud } from '@/data/api'
import { useTheme } from '@/lib/theme'

/**
 * The beta portal's chrome for people outside Diversified: navy top bar, one column, nothing from
 * the staff app. Sign out is always one tap away.
 */
export function OutsideLayout() {
  const { resolved, setTheme } = useTheme()
  const state = useSyncExternalStore(subscribeCloud, getCloudState)
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <header className="sticky top-0 z-30 bg-div-navy text-white dark:border-b dark:bg-sidebar">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 md:px-6">
          <Link to="/portal" className="flex min-w-0 items-center gap-2" aria-label="Your projects">
            <DivLogo product="Project Hub" className="max-sm:hidden" />
            <DivMark className="size-7 sm:hidden" />
          </Link>
          <BetaBadge />
          <div className="flex-1" />
          <span className="hidden max-w-56 truncate text-sm text-white/80 md:inline">{state.email}</span>
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10 hover:text-white"
            aria-label="Toggle dark mode"
            onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
          >
            {resolved === 'dark' ? <Sun /> : <Moon />}
          </Button>
          <Button variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white" onClick={() => void cloudSignOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-6 md:py-8">
        <Outlet />
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 pb-8 text-xs text-muted-foreground md:px-6">
        You see the items, updates and messages your Diversified team shares with you. Questions go to your project manager.
      </footer>
    </div>
  )
}
