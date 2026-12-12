import { Navigate, Outlet, useLocation } from 'react-router'
import { getCurrentUser } from '@/data/api'

export function RequireAuth() {
  const location = useLocation()
  if (!getCurrentUser()) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />
  return <Outlet />
}
