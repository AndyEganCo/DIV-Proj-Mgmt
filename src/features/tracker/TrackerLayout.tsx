import { ArrowUpRight, LogOut, Moon, Plus, RotateCcw, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Link, Outlet, useMatch, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { DivLogo, DivMark } from '@/components/DivMark'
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
import { getCurrentUser, getCurrentUserId, resetDemo, signOut, subscribeSession } from '@/data/api'
import { NewIssueDialog } from '@/features/issue-form/NewIssueDialog'
import { useTheme } from '@/lib/theme'
import { TRACKER_BASE } from './base'

/** Where the full platform lives once the tracker is the home page. */
export const FULL_HUB_PATH = '/home'

/**
 * The standalone issue tracker: one slim top bar and the issue screens, nothing else.
 * The full Project Hub stays one click away in the account menu.
 */
export function TrackerLayout() {
  useSyncExternalStore(subscribeSession, getCurrentUserId)
  const user = getCurrentUser()
  const navigate = useNavigate()
  const { resolved, setTheme } = useTheme()
  // ?new=issue opens the new issue form, so the home screen shortcut works here too
  const [params, setParams] = useSearchParams()
  const newIssueOpen = params.get('new') === 'issue'
  const projectMatch = useMatch(`${TRACKER_BASE}/projects/:projectId/*`)
  const filteredProjects = params.getAll('project')
  const preselect = projectMatch?.params.projectId ?? (filteredProjects.length === 1 ? filteredProjects[0] : undefined)
  const setNewIssueOpen = (next: boolean) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next) p.set('new', 'issue')
        else p.delete('new')
        return p
      },
      { replace: !next },
    )
  if (!user) return null

  return (
    <div className="flex min-h-dvh flex-col">
      <header data-print="hide" className="sticky top-0 z-30 border-b border-sidebar-border bg-sidebar text-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 md:px-8">
          <Link to={TRACKER_BASE} className="flex min-w-0 items-center gap-2" aria-label="Diversified Issue Tracker, all issues">
            <DivLogo product="Issue Tracker" className="max-sm:hidden" />
            <DivMark className="size-7 sm:hidden" />
            <span className="font-display text-sm font-bold sm:hidden">Issue Tracker</span>
          </Link>
          <div className="flex-1" />
          <Button onClick={() => setNewIssueOpen(true)} size="sm">
            <Plus />
            <span className="max-sm:sr-only">New issue</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10 hover:text-white"
            aria-label="Toggle dark mode"
            onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
          >
            {resolved === 'dark' ? <Sun /> : <Moon />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 rounded-full p-1 hover:bg-white/10 sm:pr-3" aria-label="Account">
                <UserAvatar user={user} />
                <span className="hidden text-sm font-medium md:inline">{user.name}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <div>{user.name}</div>
                <div className="text-xs font-normal text-muted-foreground">{user.title}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate(FULL_HUB_PATH)}>
                <ArrowUpRight /> Open the full Project Hub
              </DropdownMenuItem>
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
      <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 pt-6 pb-10 md:px-8 md:py-8 print:p-0">
        <Outlet />
      </main>
      <footer data-print="hide" className="border-t px-4 py-4 text-center text-xs text-muted-foreground">
        Demo build with sample projects.{' '}
        <Link to={FULL_HUB_PATH} className="font-medium text-link hover:underline">
          See the full Project Hub
        </Link>
      </footer>
      <NewIssueDialog open={newIssueOpen} onOpenChange={setNewIssueOpen} projectId={preselect} />
    </div>
  )
}
