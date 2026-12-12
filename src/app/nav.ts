import { Bell, CalendarRange, FolderKanban, Gauge, Home, ListChecks, Mail, Settings, Truck } from 'lucide-react'

/** Main navigation. Add new top level screens here. */
export const NAV = [
  { to: '/', label: 'My work', icon: Home, end: true },
  { to: '/dashboard', label: 'Dashboard', icon: Gauge, leadershipOnly: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/issues', label: 'Issues', icon: ListChecks },
  { to: '/schedule', label: 'People board', icon: CalendarRange },
  { to: '/shipping', label: 'Shipping', icon: Truck },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/outbox', label: 'Email and Teams', icon: Mail },
  { to: '/admin', label: 'Admin', icon: Settings, adminOnly: true },
] as const
