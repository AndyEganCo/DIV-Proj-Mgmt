import { useState } from 'react'
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router'
import { Button } from '@/components/ui/button'
import { featureOn } from '@/app/features'
import { cloudSignOut } from '@/data/api'
import { OutsideHomePage } from './OutsideHomePage'
import { OutsideLayout } from './OutsideLayout'
import { OutsideProjectPage } from './OutsideProjectPage'

/**
 * Everything a person outside Diversified can reach on the beta: their projects and one project's
 * shared view. Its own small router, so none of the staff app's routes exist for them.
 */
export const OUTSIDE_ROUTES: RouteObject[] = [
  {
    element: <OutsideLayout />,
    children: [
      { path: '/portal', element: <OutsideHomePage /> },
      { path: '/portal/projects/:projectId', element: <OutsideProjectPage /> },
      { path: '*', element: <Navigate to="/portal" replace /> },
    ],
  },
]

export function OutsideApp() {
  // Made once, on first render: a browser router starts following the address as soon as it exists
  const [router] = useState(() => createBrowserRouter(OUTSIDE_ROUTES))
  if (!featureOn('outsidePortal')) return <PortalNotOpen />
  return <RouterProvider router={router} />
}

/** Signed in from outside Diversified while the portal is switched off. */
export function PortalNotOpen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="grid w-full max-w-md gap-3 rounded-xl border bg-card p-6">
        <h1 className="font-display text-xl font-bold text-div-navy dark:text-white">The client portal is not open yet</h1>
        <p className="text-sm text-muted-foreground">Your Diversified project manager will let you know when you can see your project here.</p>
        <Button variant="outline" className="w-fit" onClick={() => void cloudSignOut()}>
          Sign out
        </Button>
      </div>
    </div>
  )
}
