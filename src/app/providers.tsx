import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { subscribe } from '@/data/api'
import { ThemeProvider } from '@/lib/theme'

export function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
}

/** Any write to the demo store refreshes every query, so all screens stay in sync. */
function StoreSync({ client }: { client: QueryClient }) {
  useEffect(() => {
    const unsub = subscribe(() => void client.invalidateQueries())
    return () => {
      unsub()
    }
  }, [client])
  return null
}

export function Providers({ children, client: given }: { children: ReactNode; client?: QueryClient }) {
  const [client] = useState(() => given ?? makeQueryClient())
  return (
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <TooltipProvider delayDuration={200}>
          <StoreSync client={client} />
          {children}
          <Toaster position="bottom-right" mobileOffset={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
