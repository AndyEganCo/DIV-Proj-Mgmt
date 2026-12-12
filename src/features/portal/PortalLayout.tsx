import { LogOut, Moon, RotateCcw, Sun } from 'lucide-react'
import { Link, Outlet, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { DivMark } from '@/components/DivMark'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getCurrentUser, resetDemo, signOut } from '@/data/api'
import { useTheme } from '@/lib/theme'
import { DemoTour } from '@/features/tour/DemoTour'

/** Lighter chrome for clients: no side nav, no internal tools, one column. */
export function PortalLayout() {
  const user = getCurrentUser()!
  const navigate = useNavigate()
  const { resolved, setTheme } = useTheme()

  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 md:px-6">
          <Link to="/portal" className="flex min-w-0 items-center gap-2 text-div-navy dark:text-white">
            <DivMark className="size-7" />
            <span className="font-display text-sm font-bold">Diversified</span>
            <span className="h-4 w-px bg-border" aria-hidden />
            <span className="truncate text-sm text-muted-foreground">Client portal</span>
          </Link>
          <div className="flex-1" />
          <Button variant="ghost" size="icon" aria-label="Toggle dark mode" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}>
            {resolved === 'dark' ? <Sun /> : <Moon />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 rounded-full p-1 pr-3 hover:bg-muted" aria-label="Account">
                <UserAvatar user={user} />
                <span className="hidden text-sm font-medium sm:inline">{user.name}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <div>{user.name}</div>
                <div className="text-xs font-normal text-muted-foreground">{user.title}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await signOut()
                  navigate('/sign-in')
                }}
              >
                <LogOut /> Switch person
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  resetDemo()
                  toast.success('Demo data reset')
                }}
              >
                <RotateCcw /> Reset demo data
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-6 md:py-8">
        <Outlet />
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 pb-8 text-xs text-muted-foreground md:px-6">
        You see the items, messages and documents your Diversified team shares with you. Questions go to your project manager.
      </footer>
      <DemoTour />
    </div>
  )
}
