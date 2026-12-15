import { useQuery } from '@tanstack/react-query'
import { CalendarPlus, CircleUser, Download, KeyRound, Lightbulb, ListChecks, LogOut, Mail, Moon, RotateCcw, Sun } from 'lucide-react'
import { PasswordDialog } from '@/features/auth/PasswordDialog'
import { useState, useSyncExternalStore } from 'react'
import { NavLink, Outlet, useMatch, useNavigate, useSearchParams } from 'react-router'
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
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { NewIssueButton } from '@/features/issue-form/NewIssueButton'
import { NewIssueDialog } from '@/features/issue-form/NewIssueDialog'
import { cloudConfigured, cloudSignOut, canViewPortfolio, getCurrentUser, getCurrentUserId, isAdmin, listMyNotifications, resetDemo, signOut, subscribeSession } from '@/data/api'
import { useDailyJobsOnLoad } from '@/features/notifications/hooks'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { DarkModeSuggestion } from '@/features/pwa/DarkModeSuggestion'
import { promptInstall, useCanInstall } from '@/features/pwa/install'
import { MobileTabBar } from '@/features/pwa/MobileTabBar'
import { GlobalSearch } from '@/features/search/GlobalSearch'
import { DemoTour } from '@/features/tour/DemoTour'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { useNewConversionCount } from '@/features/new-projects/hooks'
import { featureOn, homePath } from './features'
import { navItems } from './nav'
import { TopBar } from './TopBar'
import { isBeta } from '@/lib/edition'
import { useProjectIdInPath } from '@/features/projects/ProjectRefRoute'

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { data: notifications = [] } = useQuery({ queryKey: ['notifications', 'mine'], queryFn: listMyNotifications })
  const unread = notifications.filter((n) => !n.read).length
  const { data: newProjects = 0 } = useNewConversionCount()
  return (
    <nav className="flex flex-1 flex-col gap-0.5 px-3">
      {navItems().filter((item) => (!('adminOnly' in item) || isAdmin()) && (!('leadershipOnly' in item) || canViewPortfolio())).map(({ to, label, icon: Icon, ...rest }) => (
        <NavLink
          key={to}
          to={to}
          end={'end' in rest}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-white/70 transition-colors hover:bg-sidebar-accent hover:text-white',
              isActive && 'bg-white/10 text-white before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-div-blue',
            )
          }
        >
          <Icon className="size-4" />
          <span className="flex-1">{label}</span>
          {to === '/new-projects' && newProjects > 0 && (
            <span className="rounded-full bg-div-blue px-2 text-xs font-bold text-div-navy" aria-label={`${newProjects} new`}>
              {newProjects}
            </span>
          )}
          {to === '/notifications' && unread > 0 && (
            <span className="rounded-md bg-white/15 px-1.5 text-xs font-semibold text-white tabular-nums">{unread}</span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

function Brand() {
  return (
    <div className="border-b border-sidebar-border px-5 py-4 text-white">
      <DivLogo product="Project Hub" />
    </div>
  )
}

export function AppLayout() {
  // Re-render the chrome when the person changes, for example during the guided tour
  useSyncExternalStore(subscribeSession, getCurrentUserId)
  const user = getCurrentUser()
  const navigate = useNavigate()
  const { resolved, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  // The demo's stand in for the 7 AM job. On the beta the server sends the digest
  useDailyJobsOnLoad(featureOn('notifications') && !isBeta())
  const canInstall = useCanInstall()
  // ?new=issue opens the new issue form: the tab bar's New button and the home screen shortcut use it
  const [params, setParams] = useSearchParams()
  const newIssueOpen = params.get('new') === 'issue'
  const projectInPath = useProjectIdInPath()
  // The team schedule tabs use the whole window width, so they all line up
  const wide = !!useMatch('/schedule/*')
  const featureRequestsOpen = !!useMatch('/feature-requests/*')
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
  // Signed out mid render (Switch person): RequireAuth sends them to sign in next
  if (!user) return null

  const actions = (
    <>
      {featureOn('notifications') && <NotificationBell />}
      {!isBeta() && <NewIssueButton compact className="max-md:hidden" />}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle dark mode"
        onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
      >
        {resolved === 'dark' ? <Sun /> : <Moon />}
      </Button>
      {featureOn('featureRequests') && (
        // Phones have no room beside the bell: there it sits in the account menu
        <Button variant="ghost" size="icon" asChild className={cn('max-sm:hidden', featureRequestsOpen && 'bg-white/10 text-white')}>
          <NavLink to="/feature-requests" aria-label="Feature requests" title="Feature requests">
            <Lightbulb />
          </NavLink>
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex items-center gap-2 rounded-full p-1 hover:bg-muted sm:pr-3" aria-label="Account">
            <UserAvatar user={user} className={isBeta() ? 'ring-1 ring-white/40' : undefined} />
            <span className="hidden text-sm font-medium sm:inline">{user.name}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>
            <div>{user.name}</div>
            <div className="text-xs font-normal text-muted-foreground">{user.title}</div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {featureOn('profile') && (
            <DropdownMenuItem onClick={() => navigate('/profile')}>
              <CircleUser /> My profile
            </DropdownMenuItem>
          )}
          {featureOn('featureRequests') && (
            <DropdownMenuItem className="sm:hidden" onClick={() => navigate('/feature-requests')}>
              <Lightbulb /> Feature requests
            </DropdownMenuItem>
          )}
          {featureOn('demoTools') && (
            <DropdownMenuItem onClick={() => navigate('/tracker')}>
              <ListChecks /> Open the issue tracker
            </DropdownMenuItem>
          )}
          {featureOn('calendarSync') && (
            <DropdownMenuItem onClick={() => navigate('/settings/calendars')}>
              <CalendarPlus /> My calendars
            </DropdownMenuItem>
          )}
          {featureOn('emailSettings') && (
            <DropdownMenuItem onClick={() => navigate('/settings/email')}>
              <Mail /> Email notifications
            </DropdownMenuItem>
          )}
          {featureOn('demoTools') && (
            <DropdownMenuItem
              onClick={async () => {
                await signOut()
                navigate('/sign-in')
              }}
            >
              <LogOut /> Switch person
            </DropdownMenuItem>
          )}
          {cloudConfigured() && (
            <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
              <KeyRound /> Change password
            </DropdownMenuItem>
          )}
          {cloudConfigured() && (
            <DropdownMenuItem onClick={() => void cloudSignOut()}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          )}
          {canInstall && (
            <DropdownMenuItem
              onClick={async () => {
                if (await promptInstall()) toast.success('Project Hub is on your home screen')
              }}
            >
              <Download /> Install app
            </DropdownMenuItem>
          )}
          {featureOn('demoTools') && (
            <DropdownMenuItem
              onClick={() => {
                resetDemo()
                toast.success('Demo data reset')
              }}
            >
              <RotateCcw /> Reset demo data
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {cloudConfigured() && <PasswordDialog target={{ mode: 'mine', email: user.email }} open={passwordOpen} onOpenChange={setPasswordOpen} />}
    </>
  )
  const main = (
    <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-8 md:py-8 print:p-0">
      <DarkModeSuggestion />
      <Outlet />
    </main>
  )
  const newIssueDialog = <NewIssueDialog open={newIssueOpen} onOpenChange={setNewIssueOpen} projectId={projectInPath} />

  // The beta has few screens, so it uses a top bar with a hamburger on phones instead of the side nav
  if (isBeta()) {
    return (
      <div className="flex min-h-dvh flex-col">
        <TopBar actions={actions} />
        <main className={cn('mx-auto w-full min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8 print:p-0', !wide && 'max-w-screen-2xl')}>
          <DarkModeSuggestion />
          <Outlet />
        </main>
        {newIssueDialog}
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh">
      <aside data-print="hide" className="bg-sidebar sticky top-0 hidden h-dvh w-64 shrink-0 flex-col md:flex">
        <Brand />
        <div className="h-3" />
        <SideNav />
        <div className="border-t border-sidebar-border px-5 py-3 text-xs text-white/40">Demo build. Data resets on request.</div>
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="bg-sidebar w-64 border-none p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <div className="h-3" />
          <SideNav onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-print="hide" className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card px-4 md:px-8">
          <NavLink to={homePath()} className="flex items-center gap-2 md:hidden" aria-label="Diversified Project Hub, home">
            <DivMark className="size-7" />
            <span className="font-display text-sm font-bold text-div-navy dark:text-white">Project Hub</span>
          </NavLink>
          {featureOn('search') && <GlobalSearch />}
          <div className="flex-1" />
          {actions}
        </header>
        {main}
        {featureOn('tour') && <DemoTour />}
      </div>

      <MobileTabBar onNew={() => setNewIssueOpen(true)} onMore={() => setOpen(true)} />
      {newIssueDialog}
    </div>
  )
}
