import { NavLink } from 'react-router'
import { MOBILE_TABS } from '@/app/nav'
import { cn } from '@/lib/utils'

const tabClass = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium'

/**
 * Bottom tab bar for phones: My work, Issues, New, Schedule, More.
 * Hidden from md up, where the side nav takes over.
 */
export function MobileTabBar({ onNew, onMore }: { onNew: () => void; onMore: () => void }) {
  return (
    <nav
      aria-label="Tabs"
      data-print="hide"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="mx-auto flex max-w-md items-stretch px-1">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon
          if (tab.key === 'new') {
            return (
              <li key={tab.key} className="flex flex-1 justify-center">
                <button type="button" onClick={onNew} className={cn(tabClass, 'text-foreground')} aria-label="Log issue">
                  <span className="bg-div-gradient grid size-10 place-items-center rounded-full text-white shadow-md">
                    <Icon className="size-5" />
                  </span>
                  
                </button>
              </li>
            )
          }
          if (tab.key === 'more') {
            return (
              <li key={tab.key} className="flex flex-1">
                <button type="button" onClick={onMore} className={cn(tabClass, 'text-muted-foreground')}>
                  <Icon className="size-5" />
                  {tab.label}
                </button>
              </li>
            )
          }
          return (
            <li key={tab.key} className="flex flex-1">
              <NavLink
                to={tab.to}
                end={'end' in tab}
                className={({ isActive }) => cn(tabClass, isActive ? 'text-div-blue-deep dark:text-div-blue' : 'text-muted-foreground')}
              >
                {({ isActive }) => (
                  <>
                    <span className={cn('grid h-7 w-12 place-items-center rounded-full transition-colors', isActive && 'bg-div-blue/15')}>
                      <Icon className="size-5" />
                    </span>
                    {tab.label}
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
