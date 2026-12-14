import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Menu } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { DivLogo, DivMark } from '@/components/DivMark'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { canViewPortfolio, isAdmin, listMyNotifications } from '@/data/api'
import { useNewConversionCount } from '@/features/new-projects/hooks'
import { cn } from '@/lib/utils'
import { featureOn, homePath } from './features'
import { navItems } from './nav'

/** Links shown inline on wide screens. The rest go under More. */
export const INLINE_LINKS = 6

/** Nav items this person can see: switched on, and allowed by their role. */
export function useVisibleNav() {
  return navItems().filter((item) => (!('adminOnly' in item) || isAdmin()) && (!('leadershipOnly' in item) || canViewPortfolio()))
}

/** Counts shown beside a nav link: unread notifications and new sales handoffs. */
function useNavCounts(): Record<string, number> {
  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications', 'mine'],
    queryFn: listMyNotifications,
    enabled: featureOn('notifications'),
  })
  const { data: newProjects = 0 } = useNewConversionCount()
  return {
    '/notifications': notifications.filter((n) => !n.read).length,
    '/new-projects': featureOn('newProjects') ? newProjects : 0,
  }
}

function Count({ n }: { n?: number }) {
  if (!n) return null
  return <span className="rounded-md bg-white/15 px-1.5 text-xs font-semibold text-white tabular-nums">{n}</span>
}

/** The BETA tag beside the product name. */
export function BetaBadge() {
  return (
    <span className="rounded-md border border-div-blue/50 px-1.5 py-0.5 text-[10px] leading-none font-bold tracking-wider text-div-blue">
      BETA
    </span>
  )
}

/**
 * The beta's navy top bar: logo, Project Hub with a BETA tag, the switched on screens as links,
 * and the account actions on the right. Below lg the links move into a menu behind a hamburger.
 * Links come from navItems(), so a screen appears here as soon as its feature switch is on.
 */
export function TopBar({ actions }: { actions: ReactNode }) {
  const [open, setOpen] = useState(false)
  const items = useVisibleNav()
  const counts = useNavCounts()
  const { pathname } = useLocation()
  const inline = items.slice(0, items.length > INLINE_LINKS + 1 ? INLINE_LINKS : items.length)
  const overflow = items.slice(inline.length)
  const overflowActive = overflow.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))

  return (
    <header data-print="hide" className="bg-sidebar sticky top-0 z-30 text-white">
      <div className="flex h-14 items-center gap-1 px-2 sm:px-4 md:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Open menu"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Menu />
        </Button>

        <NavLink to={homePath()} className="flex min-w-0 shrink-0 items-center gap-2 rounded-md px-1 sm:mr-4" aria-label="Diversified Project Hub beta, home">
          <DivLogo product="Project Hub" className="max-sm:hidden" />
          <span className="flex items-center gap-2 sm:hidden">
            <DivMark className="size-7" />
            <span className="font-display text-sm font-bold whitespace-nowrap">Project Hub</span>
          </span>
          <BetaBadge />
        </NavLink>

        <nav aria-label="Main" className="hidden h-full items-stretch gap-1 lg:flex">
          {inline.map(({ to, label, ...rest }) => (
            <NavLink
              key={to}
              to={to}
              end={'end' in rest}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-2 px-3 text-sm font-medium whitespace-nowrap text-white/70 transition-colors hover:text-white',
                  isActive && 'text-white after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-div-blue',
                )
              }
            >
              {label}
              <Count n={counts[to]} />
            </NavLink>
          ))}
          {overflow.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  'relative flex items-center gap-1 px-3 text-sm font-medium text-white/70 outline-none hover:text-white focus-visible:text-white',
                  overflowActive && 'text-white after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-div-blue',
                )}
              >
                More <ChevronDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {overflow.map(({ to, label, icon: Icon }) => (
                  <DropdownMenuItem key={to} asChild>
                    <NavLink to={to}>
                      <Icon /> <span className="flex-1">{label}</span>
                      {counts[to] ? <span className="text-xs text-muted-foreground tabular-nums">{counts[to]}</span> : null}
                    </NavLink>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>

        <div className="flex-1" />
        {/* The actions sit on navy in both themes, so they take the dark theme's tokens */}
        <div className="dark flex items-center gap-0.5 text-foreground sm:gap-2">{actions}</div>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="bg-sidebar w-72 border-none p-0 text-white">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Screens in Project Hub</SheetDescription>
          <div className="flex h-14 items-center gap-2 border-b border-sidebar-border pr-12 pl-5">
            <DivMark className="size-7" />
            <span className="font-display text-sm font-bold whitespace-nowrap">Project Hub</span>
            <BetaBadge />
          </div>
          <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
            {items.map(({ to, label, icon: Icon, ...rest }) => (
              <NavLink
                key={to}
                to={to}
                end={'end' in rest}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-white/70 transition-colors hover:bg-sidebar-accent hover:text-white',
                    isActive && 'bg-white/10 text-white before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-div-blue',
                  )
                }
              >
                <Icon className="size-4" />
                <span className="flex-1">{label}</span>
                <Count n={counts[to]} />
              </NavLink>
            ))}
          </nav>
          <p className="mt-auto border-t border-sidebar-border px-5 py-3 text-xs text-white/50">More screens turn on here as they are ready.</p>
        </SheetContent>
      </Sheet>
    </header>
  )
}
