import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark' | 'system'

type ThemeContextValue = { theme: Theme; setTheme: (t: Theme) => void; resolved: 'light' | 'dark' }

const ThemeContext = createContext<ThemeContextValue | null>(null)

/**
 * The person's own pick. Written only when they choose Light, Dark or System, so anyone who never
 * picked follows the device. The old key was written on every load (as Light), which pinned
 * everyone to light mode, so it is dropped rather than read.
 */
export const THEME_KEY = 'dph.themeChoice'
const OLD_KEY = 'dph.theme'
const QUERY = '(prefers-color-scheme: dark)'

export function readThemeChoice(): Theme {
  try {
    localStorage.removeItem(OLD_KEY)
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
  } catch {
    return 'system'
  }
}

function systemPrefersDark() {
  return typeof window !== 'undefined' && !!window.matchMedia?.(QUERY).matches
}

export function resolveTheme(theme: Theme, deviceDark: boolean): 'light' | 'dark' {
  return theme === 'system' ? (deviceDark ? 'dark' : 'light') : theme
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readThemeChoice)
  const [deviceDark, setDeviceDark] = useState(systemPrefersDark)
  const resolved = resolveTheme(theme, deviceDark)

  // Follow the device live, for example when the OS switches to dark at sunset
  useEffect(() => {
    const mq = window.matchMedia?.(QUERY)
    if (!mq) return
    const onChange = () => setDeviceDark(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  // A pick in another tab applies here too
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) setThemeState(readThemeChoice())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolved === 'dark')
    root.style.colorScheme = resolved
  }, [resolved])

  const setTheme = (next: Theme) => {
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Private mode: the pick still applies for this visit
    }
    setThemeState(next)
  }

  return <ThemeContext.Provider value={{ theme, setTheme, resolved }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) return { theme: 'system' as Theme, setTheme: () => {}, resolved: 'light' as const }
  return ctx
}
