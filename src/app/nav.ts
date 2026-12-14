import { Bell, CalendarRange, Clock, FolderKanban, Gauge, Handshake, Home, Lightbulb, ListChecks, Mail, Map, Menu, Plus, Receipt, Settings, TrendingUp, Truck } from 'lucide-react'

/** Main navigation. Add new top level screens here. */
export const NAV = [
  { to: '/home', label: 'My work', icon: Home, end: true },
  { to: '/dashboard', label: 'Dashboard', icon: Gauge, leadershipOnly: true },
  { to: '/forecast', label: 'Forecast', icon: TrendingUp, leadershipOnly: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/new-projects', label: 'New projects', icon: Handshake },
  { to: '/issues', label: 'Issues', icon: ListChecks },
  { to: '/schedule', label: 'Team schedule', icon: CalendarRange },
  { to: '/timesheets', label: 'Timesheets', icon: Clock },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/shipping', label: 'Shipping', icon: Truck },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/outbox', label: 'Email and Teams', icon: Mail },
  { to: '/lessons', label: 'Lessons', icon: Lightbulb },
  { to: '/about', label: 'Roadmap', icon: Map },
  { to: '/admin', label: 'Admin', icon: Settings, adminOnly: true },
] as const

/**
 * Bottom tab bar on phones. 'new' opens the new issue form and 'more' opens the full nav.
 * Everything else in NAV stays one tap away under More.
 */
export const MOBILE_TABS = [
  { key: 'home', to: '/home', label: 'My work', icon: Home, end: true },
  { key: 'issues', to: '/issues', label: 'Issues', icon: ListChecks },
  { key: 'new', label: 'New', icon: Plus },
  { key: 'schedule', to: '/schedule', label: 'Schedule', icon: CalendarRange },
  { key: 'more', label: 'More', icon: Menu },
] as const
