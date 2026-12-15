import { createBrowserRouter, Navigate, useLocation, useParams, type RouteObject } from 'react-router'
import { EquipmentTab } from '@/features/equipment/EquipmentTab'
import { ProfilePage } from '@/features/profile/ProfilePage'
import { FeatureRequestPage } from '@/features/feature-requests/FeatureRequestPage'
import { FeatureRequestsPage } from '@/features/feature-requests/FeatureRequestsPage'
import { AboutPage } from '@/features/about/AboutPage'
import { AdminPage } from '@/features/admin/AdminPage'
import { RequireAdmin } from '@/features/admin/RequireAdmin'
import { SignInPage } from '@/features/auth/SignInPage'
import { ChecklistPage } from '@/features/checklists/ChecklistPage'
import { ChecklistsTab } from '@/features/checklists/ChecklistsTab'
import { SiteLogPage } from '@/features/site-logs/SiteLogPage'
import { SiteLogsTab } from '@/features/site-logs/SiteLogsTab'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { DocumentPage } from '@/features/documents/DocumentPage'
import { DocumentsTab } from '@/features/documents/DocumentsTab'
import { DrawingsTab } from '@/features/drawings/DrawingsTab'
import { DocEditorPage } from '@/features/docgen/DocEditorPage'
import { DocPrintPage } from '@/features/docgen/DocPrintPage'
import { GeneratePage } from '@/features/docgen/GeneratePage'
import { HomePage } from '@/features/home/HomePage'
import { AllIssuesPage } from '@/features/issues/AllIssuesPage'
import { ProjectIssuesPage } from '@/features/issues/ProjectIssuesPage'
import { MeetingPage } from '@/features/meeting/MeetingPage'
import { NewProjectsPage } from '@/features/new-projects/NewProjectsPage'
import { NotificationsPage } from '@/features/notifications/NotificationsPage'
import { OutboxPage } from '@/features/outbox/OutboxPage'
import { IssueDetailPage } from '@/features/issues/detail/IssueDetailPage'
import { ProjectLayout } from '@/features/projects/ProjectLayout'
import { ProjectRefRoute } from '@/features/projects/ProjectRefRoute'
import { ProjectOverviewPage } from '@/features/projects/ProjectOverviewPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ProjectListPage } from '@/features/projects/ProjectListPage'
import { ProjectInfoPage } from '@/features/projects/ProjectInfoPage'
import { ProjectSchedulePage } from '@/features/project-schedule/ProjectSchedulePage'
import { StatusReportPrintPage } from '@/features/status-report/StatusReportPrintPage'
import { StatusReportsTab } from '@/features/status-report/StatusReportsTab'
import { RisksTab } from '@/features/risks/RisksTab'
import { MinutesListPage } from '@/features/minutes/MinutesListPage'
import { MinutesPage } from '@/features/minutes/MinutesPage'
import { LabelsTab } from '@/features/labels/LabelsTab'
import { ScanPage } from '@/features/labels/ScanPage'
import { ExpensesPage } from '@/features/expenses/ExpensesPage'
import { ForecastPage } from '@/features/forecast/ForecastPage'
import { ServiceTab } from '@/features/service/ServiceTab'
import { CloseoutTab } from '@/features/closeout/CloseoutTab'
import { LessonsPage } from '@/features/lessons/LessonsPage'
import { ProjectLessonsTab } from '@/features/lessons/ProjectLessonsTab'
import { PlansTab } from '@/features/plans/PlansTab'
import { PunchListPage } from '@/features/punch/PunchListPage'
import { PunchReportPage } from '@/features/punch/PunchReportPage'
import { PunchWalkPage } from '@/features/punch/PunchWalkPage'
import { CapacityPage } from '@/features/schedule/capacity/CapacityPage'
import { RequestsPage } from '@/features/schedule/requests/RequestsPage'
import { PortalHomePage } from '@/features/portal/PortalHomePage'
import { PortalItemPage } from '@/features/portal/PortalItemPage'
import { PortalLayout } from '@/features/portal/PortalLayout'
import { PortalProjectPage } from '@/features/portal/PortalProjectPage'
import { RequirePortal } from '@/features/portal/RequirePortal'
import { InvitePage } from '@/features/portal/InvitePage'
import { ClientPortalTab } from '@/features/portal/team/ClientPortalTab'
import { BetaClientPortalTab } from '@/features/portal/team/BetaClientPortalTab'
import { SchedulePage } from '@/features/schedule/SchedulePage'
import { TeamsPage } from '@/features/schedule/TeamsPage'
import { SetupPage } from '@/features/schedule/setup/SetupPage'
import { ProjectShippingPage } from '@/features/shipping/ProjectShippingPage'
import { PurchaseOrdersTab } from '@/features/purchase-orders/PurchaseOrdersTab'
import { ShipmentsTab } from '@/features/purchase-orders/ShipmentsTab'
import { ShippingPage } from '@/features/shipping/ShippingPage'
import { CalendarSyncPage } from '@/features/calendar-sync/CalendarSyncPage'
import { EmailSettingsPage } from '@/features/email-settings/EmailSettingsPage'
import { RfiDetailPage } from '@/features/workflows/RfiDetailPage'
import { RfiLogPage } from '@/features/workflows/RfiLogPage'
import { SubmittalDetailPage } from '@/features/workflows/SubmittalDetailPage'
import { SubmittalLogPage } from '@/features/workflows/SubmittalLogPage'
import { BudgetTab } from '@/features/budget/BudgetTab'
import { ApprovalsPage } from '@/features/timesheets/ApprovalsPage'
import { TimesheetPage } from '@/features/timesheets/TimesheetPage'
import { UtilizationPage } from '@/features/timesheets/UtilizationPage'
import { ChangeOrderPage } from '@/features/change-orders/ChangeOrderPage'
import { ChangeOrdersTab } from '@/features/change-orders/ChangeOrdersTab'
import { PortalChangeOrderPage } from '@/features/change-orders/PortalChangeOrderPage'
import { TrackerLayout } from '@/features/tracker/TrackerLayout'
import { StartPage } from '@/features/tracker/StartPage'
import { TrackerHomePage, TrackerProjectOutlet } from '@/features/tracker/TrackerPages'
import { AppLayout } from './AppLayout'
import { RouteError } from './RouteError'
import { edition as currentEdition, type Edition } from '@/lib/edition'
import { issuesPathToTasks } from '@/lib/taskPaths'
import { featureOnIn, homePathIn, type FeatureKey } from './features'
import { RequireAuth } from './RequireAuth'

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
