import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { ComingSoon } from '@/components/ComingSoon'
import { AdminPage } from '@/features/admin/AdminPage'
import { RequireAdmin } from '@/features/admin/RequireAdmin'
import { SignInPage } from '@/features/auth/SignInPage'
import { DocumentPage } from '@/features/documents/DocumentPage'
import { DocumentsTab } from '@/features/documents/DocumentsTab'
import { HomePage } from '@/features/home/HomePage'
import { AllIssuesPage } from '@/features/issues/AllIssuesPage'
import { ProjectIssuesPage } from '@/features/issues/ProjectIssuesPage'
import { ProjectLayout } from '@/features/projects/ProjectLayout'
import { ProjectOverviewPage } from '@/features/projects/ProjectOverviewPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { AppLayout } from './AppLayout'
import { RequireAuth } from './RequireAuth'

/**
 * Route table. Each placeholder names the backlog area that replaces it.
 * Keep paths stable: notifications link to them.
 */
export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignInPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'projects', element: <ProjectsPage /> },
          {
            path: 'projects/:projectId',
            element: <ProjectLayout />,
            children: [
              { index: true, element: <ProjectOverviewPage /> },
              { path: 'issues', element: <ProjectIssuesPage /> },
              { path: 'issues/:issueId', element: <ComingSoon title="Issue detail">Fields, people, updates, photos and history.</ComingSoon> },
              { path: 'meeting', element: <ComingSoon title="Meeting view">Agenda items with past due on top, exportable.</ComingSoon> },
              { path: 'documents', element: <DocumentsTab /> },
              { path: 'documents/:documentId', element: <DocumentPage /> },
              { path: 'shipping', element: <ComingSoon title="Project shipping">POs, shipments and what has arrived per room.</ComingSoon> },
              { path: 'team', element: <ComingSoon title="Team and schedule">Who is booked on this project and when.</ComingSoon> },
            ],
          },
          { path: 'issues', element: <AllIssuesPage /> },
          { path: 'schedule', element: <ComingSoon title="People board">Engineers by sprint, capacity heat map and requests.</ComingSoon> },
          { path: 'shipping', element: <ComingSoon title="Shipping">Inbound email queue, late shipments and tracking.</ComingSoon> },
          { path: 'notifications', element: <ComingSoon title="Notifications" /> },
          { path: 'outbox', element: <ComingSoon title="Email and Teams outbox">Every email and Teams post the app would have sent.</ComingSoon> },
          { path: 'admin', element: <RequireAdmin />, children: [{ index: true, element: <AdminPage /> }] },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]

export const createRouter = () => createBrowserRouter(routes)
