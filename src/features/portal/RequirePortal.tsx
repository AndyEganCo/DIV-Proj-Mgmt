import { Navigate, Outlet } from 'react-router'
import { isClientUser } from '@/data/api'

/** The portal is for client accounts. Diversified people go back to the hub. */
export function RequirePortal() {
  if (!isClientUser()) return <Navigate to="/" replace />
  return <Outlet />
}
