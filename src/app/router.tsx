import { lazy, useState, type ComponentType } from 'react'
import { createBrowserRouter, Navigate, useLocation, useParams, type RouteObject } from 'react-router'
import { RequireAdmin } from '@/features/admin/RequireAdmin'
import { ProjectLayout } from '@/features/projects/ProjectLayout'
import { ProjectRefRoute } from '@/features/projects/ProjectRefRoute'
import { PortalLayout } from '@/features/portal/PortalLayout'
import { RequirePortal } from '@/features/portal/RequirePortal'
import { TrackerLayout } from '@/features/tracker/TrackerLayout'
import { AppLayout } from './AppLayout'
import { RouteError } from './RouteError'
import { edition as currentEdition, type Edition } from '@/lib/edition'
import { issuesPathToTasks } from '@/lib/taskPaths'
import { featureOnIn, homePathIn, type FeatureKey } from './features'
import { RequireAuth } from './RequireAuth'

/**
 * Each screen is its own download, fetched the first time it opens, so the app shell and the
 * first page load without the code for every other screen. Layouts show a page outline while a
 * screen's code arrives (PageSuspense in AppLayout, ProjectLayout and the other layouts).
 */
const testPreloads: Promise<unknown>[] = []
/** Tests only: resolves once every screen's code has loaded, so a render never waits on it. */
export const screensLoaded = () => Promise.all(testPreloads)

function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  let loaded: ComponentType | null = null
  const start = () =>
    load().then((m) => {
      loaded = m[name] as ComponentType
      return { default: loaded }
    })
  const Lazy = lazy(start)
  // Tests load every screen up front, as the app did before screens were split
  if (import.meta.env.MODE === 'test') testPreloads.push(start())
  // A screen whose code is already here renders at once, with no placeholder in between
  return function Page() {
    const [Screen] = useState<ComponentType>(() => loaded ?? Lazy)
    return <Screen />
  }
}

const EquipmentTab = page(() => import('@/features/equipment/EquipmentTab'), 'EquipmentTab')
const ProfilePage = page(() => import('@/features/profile/ProfilePage'), 'ProfilePage')
const FeatureRequestPage = page(() => import('@/features/feature-requests/FeatureRequestPage'), 'FeatureRequestPage')
const FeatureRequestsPage = page(() => import('@/features/feature-requests/FeatureRequestsPage'), 'FeatureRequestsPage')
const AboutPage = page(() => import('@/features/about/AboutPage'), 'AboutPage')
const AdminPage = page(() => import('@/features/admin/AdminPage'), 'AdminPage')
const SignInPage = page(() => import('@/features/auth/SignInPage'), 'SignInPage')
const ChecklistPage = page(() => import('@/features/checklists/ChecklistPage'), 'ChecklistPage')
const ChecklistsTab = page(() => import('@/features/checklists/ChecklistsTab'), 'ChecklistsTab')
const SiteLogPage = page(() => import('@/features/site-logs/SiteLogPage'), 'SiteLogPage')
const SiteLogsTab = page(() => import('@/features/site-logs/SiteLogsTab'), 'SiteLogsTab')
const DashboardPage = page(() => import('@/features/dashboard/DashboardPage'), 'DashboardPage')
const DocumentPage = page(() => import('@/features/documents/DocumentPage'), 'DocumentPage')
const DocumentsTab = page(() => import('@/features/documents/DocumentsTab'), 'DocumentsTab')
const DrawingsTab = page(() => import('@/features/drawings/DrawingsTab'), 'DrawingsTab')
const DocEditorPage = page(() => import('@/features/docgen/DocEditorPage'), 'DocEditorPage')
const DocPrintPage = page(() => import('@/features/docgen/DocPrintPage'), 'DocPrintPage')
const GeneratePage = page(() => import('@/features/docgen/GeneratePage'), 'GeneratePage')
const HomePage = page(() => import('@/features/home/HomePage'), 'HomePage')
const AllIssuesPage = page(() => import('@/features/issues/AllIssuesPage'), 'AllIssuesPage')
const ProjectIssuesPage = page(() => import('@/features/issues/ProjectIssuesPage'), 'ProjectIssuesPage')
const MeetingPage = page(() => import('@/features/meeting/MeetingPage'), 'MeetingPage')
const NewProjectsPage = page(() => import('@/features/new-projects/NewProjectsPage'), 'NewProjectsPage')
const NotificationsPage = page(() => import('@/features/notifications/NotificationsPage'), 'NotificationsPage')
const OutboxPage = page(() => import('@/features/outbox/OutboxPage'), 'OutboxPage')
const IssueDetailPage = page(() => import('@/features/issues/detail/IssueDetailPage'), 'IssueDetailPage')
const ProjectOverviewPage = page(() => import('@/features/projects/ProjectOverviewPage'), 'ProjectOverviewPage')
const ProjectsPage = page(() => import('@/features/projects/ProjectsPage'), 'ProjectsPage')
const ProjectListPage = page(() => import('@/features/projects/ProjectListPage'), 'ProjectListPage')
const ProjectInfoPage = page(() => import('@/features/projects/ProjectInfoPage'), 'ProjectInfoPage')
const ProjectSchedulePage = page(() => import('@/features/project-schedule/ProjectSchedulePage'), 'ProjectSchedulePage')
const StatusReportPrintPage = page(() => import('@/features/status-report/StatusReportPrintPage'), 'StatusReportPrintPage')
const StatusReportsTab = page(() => import('@/features/status-report/StatusReportsTab'), 'StatusReportsTab')
const RisksTab = page(() => import('@/features/risks/RisksTab'), 'RisksTab')
const MinutesListPage = page(() => import('@/features/minutes/MinutesListPage'), 'MinutesListPage')
const MinutesPage = page(() => import('@/features/minutes/MinutesPage'), 'MinutesPage')
const LabelsTab = page(() => import('@/features/labels/LabelsTab'), 'LabelsTab')
const ScanPage = page(() => import('@/features/labels/ScanPage'), 'ScanPage')
const ExpensesPage = page(() => import('@/features/expenses/ExpensesPage'), 'ExpensesPage')
const ForecastPage = page(() => import('@/features/forecast/ForecastPage'), 'ForecastPage')
const ServiceTab = page(() => import('@/features/service/ServiceTab'), 'ServiceTab')
const CloseoutTab = page(() => import('@/features/closeout/CloseoutTab'), 'CloseoutTab')
const LessonsPage = page(() => import('@/features/lessons/LessonsPage'), 'LessonsPage')
const ProjectLessonsTab = page(() => import('@/features/lessons/ProjectLessonsTab'), 'ProjectLessonsTab')
const PlansTab = page(() => import('@/features/plans/PlansTab'), 'PlansTab')
const PunchListPage = page(() => import('@/features/punch/PunchListPage'), 'PunchListPage')
const PunchReportPage = page(() => import('@/features/punch/PunchReportPage'), 'PunchReportPage')
const PunchWalkPage = page(() => import('@/features/punch/PunchWalkPage'), 'PunchWalkPage')
const CapacityPage = page(() => import('@/features/schedule/capacity/CapacityPage'), 'CapacityPage')
const RequestsPage = page(() => import('@/features/schedule/requests/RequestsPage'), 'RequestsPage')
const PortalHomePage = page(() => import('@/features/portal/PortalHomePage'), 'PortalHomePage')
const PortalItemPage = page(() => import('@/features/portal/PortalItemPage'), 'PortalItemPage')
const PortalProjectPage = page(() => import('@/features/portal/PortalProjectPage'), 'PortalProjectPage')
const InvitePage = page(() => import('@/features/portal/InvitePage'), 'InvitePage')
const ClientPortalTab = page(() => import('@/features/portal/team/ClientPortalTab'), 'ClientPortalTab')
const BetaClientPortalTab = page(() => import('@/features/portal/team/BetaClientPortalTab'), 'BetaClientPortalTab')
const SchedulePage = page(() => import('@/features/schedule/SchedulePage'), 'SchedulePage')
const TeamsPage = page(() => import('@/features/schedule/TeamsPage'), 'TeamsPage')
const SetupPage = page(() => import('@/features/schedule/setup/SetupPage'), 'SetupPage')
const ProjectShippingPage = page(() => import('@/features/shipping/ProjectShippingPage'), 'ProjectShippingPage')
const PurchaseOrdersTab = page(() => import('@/features/purchase-orders/PurchaseOrdersTab'), 'PurchaseOrdersTab')
const ShipmentsTab = page(() => import('@/features/purchase-orders/ShipmentsTab'), 'ShipmentsTab')
const ShippingPage = page(() => import('@/features/shipping/ShippingPage'), 'ShippingPage')
const CalendarSyncPage = page(() => import('@/features/calendar-sync/CalendarSyncPage'), 'CalendarSyncPage')
const EmailSettingsPage = page(() => import('@/features/email-settings/EmailSettingsPage'), 'EmailSettingsPage')
const RfiDetailPage = page(() => import('@/features/workflows/RfiDetailPage'), 'RfiDetailPage')
const RfiLogPage = page(() => import('@/features/workflows/RfiLogPage'), 'RfiLogPage')
const SubmittalDetailPage = page(() => import('@/features/workflows/SubmittalDetailPage'), 'SubmittalDetailPage')
const SubmittalLogPage = page(() => import('@/features/workflows/SubmittalLogPage'), 'SubmittalLogPage')
const BudgetTab = page(() => import('@/features/budget/BudgetTab'), 'BudgetTab')
const ApprovalsPage = page(() => import('@/features/timesheets/ApprovalsPage'), 'ApprovalsPage')
const TimesheetPage = page(() => import('@/features/timesheets/TimesheetPage'), 'TimesheetPage')
const UtilizationPage = page(() => import('@/features/timesheets/UtilizationPage'), 'UtilizationPage')
const ChangeOrderPage = page(() => import('@/features/change-orders/ChangeOrderPage'), 'ChangeOrderPage')
const ChangeOrdersTab = page(() => import('@/features/change-orders/ChangeOrdersTab'), 'ChangeOrdersTab')
const PortalChangeOrderPage = page(() => import('@/features/change-orders/PortalChangeOrderPage'), 'PortalChangeOrderPage')
const StartPage = page(() => import('@/features/tracker/StartPage'), 'StartPage')
const TrackerHomePage = page(() => import('@/features/tracker/TrackerPages'), 'TrackerHomePage')
const TrackerProjectOutlet = page(() => import('@/features/tracker/TrackerPages'), 'TrackerProjectOutlet')


/** Sends a switched off or unknown project tab to the project's first tab. */
function ToProject() {
  const { projectId } = useParams()
  return <Navigate to={`/projects/${encodeURIComponent(projectId ?? '')}`} replace />
}

/**
 * Sends an old /issues address to the same place under /tasks, keeping the rest of the path,
 * the query and the hash, so links in emails and notices sent before the rename still work.
 */
function IssuesToTasks() {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={{ pathname: issuesPathToTasks(pathname), search, hash }} replace />
}

/**
 * Route table. Keep paths stable: notifications link to them.
 * A route tied to a feature exists only while that feature is on (see ./features.ts), so a
 * switched off screen cannot be reached by link or typed address: it lands on the home path.
 */
export function buildRoutes(edition: Edition = currentEdition()): RouteObject[] {
  const on = (key: FeatureKey) => featureOnIn(edition, key)
  const home = homePathIn(edition)
  const demo = edition === 'demo'
  /** Keep the routes whose feature is on. A route with no feature is always on. */
  const pick = (list: [FeatureKey | null, RouteObject][]): RouteObject[] => list.filter(([key]) => key === null || on(key)).map(([, r]) => r)

  const projectChildren = pick([
    [null, { index: true, element: on('projects') ? <ProjectOverviewPage /> : on('projectList') ? <ProjectInfoPage /> : <Navigate to="tasks" replace /> }],
    ['issues', { path: 'tasks', element: <ProjectIssuesPage /> }],
    ['issues', { path: 'tasks/:issueId', element: <IssueDetailPage /> }],
    // Issues were renamed Tasks (Andy, Dec 15). Old links, sent emails and notices included, still land.
    ['issues', { path: 'issues/*', element: <IssuesToTasks /> }],
    ['punch', { path: 'punch', element: <PunchListPage /> }],
    ['drawings', { path: 'drawings', element: <DrawingsTab /> }],
    ['checklists', { path: 'checklists', element: <ChecklistsTab /> }],
    ['siteLogs', { path: 'logs', element: <SiteLogsTab /> }],
    ['siteLogs', { path: 'logs/:logId', element: <SiteLogPage /> }],
    ['checklists', { path: 'checklists/:checklistId', element: <ChecklistPage /> }],
    ['meeting', { path: 'meeting', element: <MeetingPage /> }],
    ['meeting', { path: 'meeting/minutes', element: <MinutesListPage /> }],
    ['meeting', { path: 'meeting/minutes/:minutesId', element: <MinutesPage /> }],
    ['documents', { path: 'documents', element: <DocumentsTab /> }],
    ['documents', { path: 'documents/:documentId', element: <DocumentPage /> }],
    ['generate', { path: 'generate', element: <GeneratePage /> }],
    ['generate', { path: 'generate/:docId', element: <DocEditorPage /> }],
    ['rfis', { path: 'rfis', element: <RfiLogPage /> }],
    ['rfis', { path: 'rfis/:rfiId', element: <RfiDetailPage /> }],
    ['submittals', { path: 'submittals', element: <SubmittalLogPage /> }],
    ['submittals', { path: 'submittals/:submittalId', element: <SubmittalDetailPage /> }],
    ['equipment', { path: 'equipment', element: <EquipmentTab /> }],
    ['shipping', { path: 'shipping', element: <ProjectShippingPage /> }],
    // The demo keeps its D365 shipping page; the beta's Shipping tab lists tracking on hand entered POs
    ...(on('shipping') ? [] : ([['purchaseOrders', { path: 'shipping', element: <ShipmentsTab /> }]] as [FeatureKey, RouteObject][])),
    ['purchaseOrders', { path: 'purchase-orders', element: <PurchaseOrdersTab /> }],
    ['projectSchedule', { path: 'schedule', element: <ProjectSchedulePage /> }],
    ['changeOrders', { path: 'change-orders', element: <ChangeOrdersTab /> }],
    ['changeOrders', { path: 'change-orders/:changeOrderId', element: <ChangeOrderPage /> }],
    ['budget', { path: 'budget', element: <BudgetTab /> }],
    ['statusReports', { path: 'status', element: <StatusReportsTab /> }],
    ['statusReports', { path: 'status/:reportId', element: <StatusReportsTab /> }],
    ['risks', { path: 'risks', element: <RisksTab /> }],
    ['labels', { path: 'labels', element: <LabelsTab /> }],
    ['closeout', { path: 'closeout', element: <CloseoutTab /> }],
    ['service', { path: 'service', element: <ServiceTab /> }],
    // The demo's portal tab on demo data, or on the beta the real access list and conversation
    on('portal') ? ['portal', { path: 'client', element: <ClientPortalTab /> }] : ['outsidePortal', { path: 'client', element: <BetaClientPortalTab /> }],
    ['lessons', { path: 'lessons', element: <ProjectLessonsTab /> }],
    ['plans', { path: 'plans', element: <PlansTab /> }],
    // Old tab, kept so saved links land on the team schedule
    ['schedule', { path: 'team', element: <Navigate to="/schedule" replace /> }],
    // A switched off tab, or a typo, lands on the project's first tab
    [null, { path: '*', element: <ToProject /> }],
  ])

  const appChildren = pick([
    ['myWork', { path: 'home', element: <HomePage /> }],
    ['dashboard', { path: 'dashboard', element: <DashboardPage /> }],
    ['forecast', { path: 'forecast', element: <ForecastPage /> }],
    // The demo's card overview, or on the beta the plain list with the D365 export import
    on('projects') ? ['projects', { path: 'projects', element: <ProjectsPage /> }] : ['projectList', { path: 'projects', element: <ProjectListPage /> }],
    [null, { path: 'projects/:projectId', element: <ProjectRefRoute />, children: [{ element: <ProjectLayout />, children: projectChildren }] }],
    ['newProjects', { path: 'new-projects', element: <NewProjectsPage /> }],
    ['issues', { path: 'tasks', element: <AllIssuesPage /> }],
    ['issues', { path: 'issues/*', element: <IssuesToTasks /> }],
    ['schedule', { path: 'schedule', element: <SchedulePage /> }],
    ['schedule', { path: 'schedule/teams', element: <TeamsPage /> }],
    ['schedule', { path: 'schedule/capacity', element: <CapacityPage /> }],
    ['schedule', { path: 'schedule/requests', element: <RequestsPage /> }],
    ['schedule', { path: 'schedule/setup', element: on('adminSettings') ? <SetupPage /> : <Navigate to="/admin?tab=users" replace /> }],
    ['timesheets', { path: 'schedule/utilization', element: <UtilizationPage /> }],
    ['timesheets', { path: 'timesheets', element: <TimesheetPage /> }],
    ['expenses', { path: 'expenses', element: <ExpensesPage /> }],
    ['lessons', { path: 'lessons', element: <LessonsPage /> }],
    ['timesheets', { path: 'timesheets/approvals', element: <ApprovalsPage /> }],
    ['shipping', { path: 'shipping', element: <ShippingPage /> }],
    ['notifications', { path: 'notifications', element: <NotificationsPage /> }],
    ['profile', { path: 'profile', element: <ProfilePage /> }],
    ['profile', { path: 'profile/:userId', element: <ProfilePage /> }],
    ['featureRequests', { path: 'feature-requests', element: <FeatureRequestsPage /> }],
    ['featureRequests', { path: 'feature-requests/:requestId', element: <FeatureRequestPage /> }],
    ['calendarSync', { path: 'settings/calendars', element: <CalendarSyncPage /> }],
    ['emailSettings', { path: 'settings/email', element: <EmailSettingsPage /> }],
    ['outbox', { path: 'outbox', element: <OutboxPage /> }],
    ['roadmap', { path: 'about', element: <AboutPage /> }],
    ['admin', { path: 'admin', element: <RequireAdmin />, children: [{ index: true, element: <AdminPage /> }] }],
    [null, { path: '*', element: <Navigate to={home} replace /> }],
  ])

  const signedIn = pick([
    // Full screen field and print views, outside the app chrome
    ['punch', { path: 'projects/:projectId/punch/walk', element: <ProjectRefRoute><PunchWalkPage /></ProjectRefRoute> }],
    ['punch', { path: 'projects/:projectId/punch/report', element: <ProjectRefRoute><PunchReportPage /></ProjectRefRoute> }],
    ['statusReports', { path: 'projects/:projectId/status/:reportId/print', element: <ProjectRefRoute><StatusReportPrintPage /></ProjectRefRoute> }],
    ['generate', { path: 'projects/:projectId/generate/:docId/print', element: <ProjectRefRoute><DocPrintPage /></ProjectRefRoute> }],
    // QR label target on a rack or room door, built for a phone
    ['labels', { path: 'scan/:kind/:targetId', element: <ScanPage /> }],
    // Client portal: client accounts only, with its own lighter chrome
    [
      'portal',
      {
        path: 'portal',
        element: <RequirePortal />,
        children: [
          {
            element: <PortalLayout />,
            children: [
              { index: true, element: <PortalHomePage /> },
              { path: 'projects/:projectId', element: <ProjectRefRoute><PortalProjectPage /></ProjectRefRoute> },
              { path: 'projects/:projectId/items/:itemId', element: <ProjectRefRoute><PortalItemPage /></ProjectRefRoute> },
              { path: 'projects/:projectId/change-orders/:changeOrderId', element: <ProjectRefRoute><PortalChangeOrderPage /></ProjectRefRoute> },
              { path: '*', element: <Navigate to="/portal" replace /> },
            ],
          },
        ],
      },
    ],
    [null, { element: <AppLayout />, children: [{ errorElement: <RouteError />, children: appChildren }] }],
  ])

  // The demo opens on a choice: the standalone issue tracker or the full Project Hub.
  // The beta is one site: the Project Hub, with only the switched on features.
  const entry: RouteObject[] = demo
    ? [
        { index: true, element: <StartPage /> },
        {
          path: '/tracker',
          element: <TrackerLayout />,
          children: [
            { index: true, element: <TrackerHomePage /> },
            {
              path: 'projects/:projectId',
              element: (
                <ProjectRefRoute>
                  <TrackerProjectOutlet />
                </ProjectRefRoute>
              ),
              children: [
                { path: 'tasks/:issueId', element: <IssueDetailPage /> },
                { path: 'issues/*', element: <IssuesToTasks /> },
              ],
            },
            { path: '*', element: <Navigate to="/tracker" replace /> },
          ],
        },
      ]
    : [
        { index: true, element: <Navigate to={home} replace /> },
        { path: '/tracker/*', element: <Navigate to={home} replace /> },
      ]

  return [
    { path: '/sign-in', element: on('demoTools') ? <SignInPage /> : <Navigate to={home} replace /> },
    // Portal invite link from the email. Works before sign in.
    ...(on('portal') ? [{ path: '/invite/:token', element: <InvitePage /> }] : []),
    ...entry,
    { element: <RequireAuth />, children: signedIn },
  ]
}

export const routes = buildRoutes()

export const createRouter = () => createBrowserRouter(routes)
