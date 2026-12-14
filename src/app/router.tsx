import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { EquipmentTab } from '@/features/equipment/EquipmentTab'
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
import { ProjectOverviewPage } from '@/features/projects/ProjectOverviewPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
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
import { SchedulePage } from '@/features/schedule/SchedulePage'
import { TeamsPage } from '@/features/schedule/TeamsPage'
import { ProjectShippingPage } from '@/features/shipping/ProjectShippingPage'
import { ShippingPage } from '@/features/shipping/ShippingPage'
import { CalendarSyncPage } from '@/features/calendar-sync/CalendarSyncPage'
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
import { RequireAuth } from './RequireAuth'

/**
 * Route table. Each placeholder names the backlog area that replaces it.
 * Keep paths stable: notifications link to them.
 */
export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignInPage /> },
  // Portal invite link from the email. Works before sign in.
  { path: '/invite/:token', element: <InvitePage /> },
  // First screen after the site password: issue tracker on its own, or the full Project Hub
  { index: true, element: <StartPage /> },
  // Path 1: the standalone issue tracker. It signs in a demo person itself and links nowhere else.
  {
    path: '/tracker',
    element: <TrackerLayout />,
    children: [
      { index: true, element: <TrackerHomePage /> },
      {
        path: 'projects/:projectId',
        element: <TrackerProjectOutlet />,
        children: [{ path: 'issues/:issueId', element: <IssueDetailPage /> }],
      },
      { path: '*', element: <Navigate to="/tracker" replace /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      // Full screen field and print views, outside the app chrome
      { path: 'projects/:projectId/punch/walk', element: <PunchWalkPage /> },
      { path: 'projects/:projectId/punch/report', element: <PunchReportPage /> },
      { path: 'projects/:projectId/status/:reportId/print', element: <StatusReportPrintPage /> },
      { path: 'projects/:projectId/generate/:docId/print', element: <DocPrintPage /> },
      // QR label target on a rack or room door, built for a phone
      { path: 'scan/:kind/:targetId', element: <ScanPage /> },
      // Client portal: client accounts only, with its own lighter chrome
      {
        path: 'portal',
        element: <RequirePortal />,
        children: [
          {
            element: <PortalLayout />,
            children: [
              { index: true, element: <PortalHomePage /> },
              { path: 'projects/:projectId', element: <PortalProjectPage /> },
              { path: 'projects/:projectId/items/:itemId', element: <PortalItemPage /> },
              { path: 'projects/:projectId/change-orders/:changeOrderId', element: <PortalChangeOrderPage /> },
              { path: '*', element: <Navigate to="/portal" replace /> },
            ],
          },
        ],
      },
      {
        element: <AppLayout />,
        children: [
          { path: 'home', element: <HomePage /> },
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'forecast', element: <ForecastPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          {
            path: 'projects/:projectId',
            element: <ProjectLayout />,
            children: [
              { index: true, element: <ProjectOverviewPage /> },
              { path: 'issues', element: <ProjectIssuesPage /> },
              { path: 'issues/:issueId', element: <IssueDetailPage /> },
              { path: 'punch', element: <PunchListPage /> },
              { path: 'drawings', element: <DrawingsTab /> },
              { path: 'checklists', element: <ChecklistsTab /> },
              { path: 'logs', element: <SiteLogsTab /> },
              { path: 'logs/:logId', element: <SiteLogPage /> },
              { path: 'checklists/:checklistId', element: <ChecklistPage /> },
              { path: 'meeting', element: <MeetingPage /> },
              { path: 'meeting/minutes', element: <MinutesListPage /> },
              { path: 'meeting/minutes/:minutesId', element: <MinutesPage /> },
              { path: 'documents', element: <DocumentsTab /> },
              { path: 'documents/:documentId', element: <DocumentPage /> },
              { path: 'generate', element: <GeneratePage /> },
              { path: 'generate/:docId', element: <DocEditorPage /> },
              { path: 'rfis', element: <RfiLogPage /> },
              { path: 'rfis/:rfiId', element: <RfiDetailPage /> },
              { path: 'submittals', element: <SubmittalLogPage /> },
              { path: 'submittals/:submittalId', element: <SubmittalDetailPage /> },
              { path: 'equipment', element: <EquipmentTab /> },
              { path: 'shipping', element: <ProjectShippingPage /> },
              { path: 'schedule', element: <ProjectSchedulePage /> },
              { path: 'change-orders', element: <ChangeOrdersTab /> },
              { path: 'change-orders/:changeOrderId', element: <ChangeOrderPage /> },
              { path: 'budget', element: <BudgetTab /> },
              { path: 'status', element: <StatusReportsTab /> },
              { path: 'status/:reportId', element: <StatusReportsTab /> },
              { path: 'risks', element: <RisksTab /> },
              { path: 'labels', element: <LabelsTab /> },
              { path: 'closeout', element: <CloseoutTab /> },
              { path: 'service', element: <ServiceTab /> },
              { path: 'client', element: <ClientPortalTab /> },
              { path: 'lessons', element: <ProjectLessonsTab /> },
              { path: 'plans', element: <PlansTab /> },
              // Old tab, kept so saved links land on the team schedule
              { path: 'team', element: <Navigate to="/schedule" replace /> },
            ],
          },
          { path: 'new-projects', element: <NewProjectsPage /> },
          { path: 'issues', element: <AllIssuesPage /> },
          { path: 'schedule', element: <SchedulePage /> },
          { path: 'schedule/teams', element: <TeamsPage /> },
          { path: 'schedule/capacity', element: <CapacityPage /> },
          { path: 'schedule/requests', element: <RequestsPage /> },
          { path: 'schedule/utilization', element: <UtilizationPage /> },
          { path: 'timesheets', element: <TimesheetPage /> },
          { path: 'expenses', element: <ExpensesPage /> },
          { path: 'lessons', element: <LessonsPage /> },
          { path: 'timesheets/approvals', element: <ApprovalsPage /> },
          { path: 'shipping', element: <ShippingPage /> },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'settings/calendars', element: <CalendarSyncPage /> },
          { path: 'outbox', element: <OutboxPage /> },
          { path: 'about', element: <AboutPage /> },
          { path: 'admin', element: <RequireAdmin />, children: [{ index: true, element: <AdminPage /> }] },
          { path: '*', element: <Navigate to="/home" replace /> },
        ],
      },
    ],
  },
]

export const createRouter = () => createBrowserRouter(routes)
