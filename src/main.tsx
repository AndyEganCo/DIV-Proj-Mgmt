import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { Analytics } from '@vercel/analytics/react'
import { registerSW } from 'virtual:pwa-register'
import { Providers } from '@/app/providers'
import { createRouter } from '@/app/router'
import { PageSuspense } from '@/components/PageOutline'
import { CloudGate } from '@/features/auth/CloudGate'
import { listenForInstallPrompt } from '@/features/pwa/install'
import './index.css'

// Installable app: catch the install prompt early and cache the app shell for offline use
listenForInstallPrompt()
if (import.meta.env.PROD) registerSW({ immediate: true })

const router = createRouter()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <CloudGate>
        <PageSuspense>
          <RouterProvider router={router} />
        </PageSuspense>
      </CloudGate>
      <Analytics />
    </Providers>
  </StrictMode>,
)
