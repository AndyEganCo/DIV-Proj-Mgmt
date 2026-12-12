import { Navigate, Outlet, useLocation } from 'react-router'
import { getCurrentUser, isExternalUser } from '@/data/api'

export function RequireAuth() {
  const location = useLocation()
  const user = getCurrentUser()
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />
  // Client accounts only ever see the portal
  if (isExternalUser(user) && !location.pathname.startsWith('/portal')) return <Navigate to="/portal" replace />
  return <Outlet />
}
