import { Navigate, Outlet } from 'react-router'
import { isExternalUser } from '@/data/api'

/** The portal is for client accounts. Diversified people go back to the hub. */
export function RequirePortal() {
  if (!isExternalUser()) return <Navigate to="/home" replace />
  return <Outlet />
}
