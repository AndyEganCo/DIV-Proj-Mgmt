import { featureOn, type FeatureKey } from './features'
import { Bell, CalendarRange, Clock, FolderKanban, Gauge, Handshake, Home, Lightbulb, ListChecks, Mail, Map, Menu, Plus, Receipt, Settings, TrendingUp, Truck } from 'lucide-react'

/** Main navigation. Add new top level screens here. */
export const NAV = [
  { to: '/home', feature: 'myWork', label: 'My work', icon: Home, end: true },
  { to: '/dashboard', feature: 'dashboard', label: 'Dashboard', icon: Gauge, leadershipOnly: true },
  { to: '/forecast', feature: 'forecast', label: 'Forecast', icon: TrendingUp, leadershipOnly: true },
  { to: '/projects', feature: ['projects', 'projectList'], label: 'Projects', icon: FolderKanban },
  { to: '/new-projects', feature: 'newProjects', label: 'New projects', icon: Handshake },
  { to: '/issues', feature: 'issues', label: 'Issues', icon: ListChecks },
  { to: '/schedule', feature: 'schedule', label: 'Team schedule', icon: CalendarRange },
  { to: '/timesheets', feature: 'timesheets', label: 'Timesheets', icon: Clock },
  { to: '/expenses', feature: 'expenses', label: 'Expenses', icon: Receipt },
  { to: '/shipping', feature: 'shipping', label: 'Shipping', icon: Truck },
  { to: '/notifications', feature: 'notifications', label: 'Notifications', icon: Bell },
  { to: '/outbox', feature: 'outbox', label: 'Email and Teams', icon: Mail },
  { to: '/lessons', feature: 'lessons', label: 'Lessons', icon: Lightbulb },
  { to: '/about', feature: 'roadmap', label: 'Roadmap', icon: Map },
  { to: '/admin', feature: 'admin', label: 'Admin', icon: Settings, adminOnly: true },
] as const satisfies readonly { to: string; feature: FeatureKey | readonly FeatureKey[]; [key: string]: unknown }[]

/** An item shows when its feature, or any of its features, is on. */
const anyOn = (feature: FeatureKey | readonly FeatureKey[]) => (typeof feature === 'string' ? featureOn(feature) : feature.some(featureOn))

/** Nav items whose feature is on in this build. */
export const navItems = () => NAV.filter((item) => anyOn(item.feature))

/**
 * Bottom tab bar on phones. 'new' opens the new issue form and 'more' opens the full nav.
 * Everything else in NAV stays one tap away under More.
 */
export const MOBILE_TABS = [
  { key: 'home', feature: 'myWork', to: '/home', label: 'My work', icon: Home, end: true },
  { key: 'issues', feature: 'issues', to: '/issues', label: 'Issues', icon: ListChecks },
  { key: 'new', label: 'New', icon: Plus },
  { key: 'schedule', feature: 'schedule', to: '/schedule', label: 'Schedule', icon: CalendarRange },
  { key: 'more', label: 'More', icon: Menu },
] as const

/** Phone tabs whose feature is on. New and More always show. */
export const mobileTabs = () => MOBILE_TABS.filter((tab) => !('feature' in tab) || featureOn(tab.feature))
