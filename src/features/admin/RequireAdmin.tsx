import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router'
import { toast } from 'sonner'
import { isAdmin } from '@/data/api'

/** Route guard for admin screens. Everyone else goes back to My work. */
export function RequireAdmin() {
  const allowed = isAdmin()
  useEffect(() => {
    if (!allowed) toast.error('Admin settings are for admins only')
  }, [allowed])
  return allowed ? <Outlet /> : <Navigate to="/home" replace />
}
