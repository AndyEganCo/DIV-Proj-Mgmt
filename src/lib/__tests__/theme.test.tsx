import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeMenuButton } from '@/components/ThemeMenu'
import { THEME_KEY, ThemeProvider, readThemeChoice, resolveTheme, useTheme } from '@/lib/theme'

let deviceDark = false
const listeners = new Set<() => void>()

function setDevice(dark: boolean) {
  deviceDark = dark
  listeners.forEach((l) => l())
}

beforeEach(() => {
  localStorage.clear()
  deviceDark = false
  listeners.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('dark') && deviceDark
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

function Probe() {
  const { theme, resolved } = useTheme()
  return (
    <p>
      {theme} {resolved}
    </p>
  )
}

describe('theme', () => {
  it('resolves System from the device', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
  })

  it('ignores the old saved theme so people who never picked follow the device', () => {
    localStorage.setItem('dph.theme', 'light')
    expect(readThemeChoice()).toBe('system')
    expect(localStorage.getItem('dph.theme')).toBeNull()
  })

  it('follows the device live when nothing is picked, and saves nothing', () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByText('system light')).toBeInTheDocument()
    act(() => setDevice(true))
    expect(screen.getByText('system dark')).toBeInTheDocument()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    act(() => setDevice(false))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('keeps a manual pick over the device and remembers it', async () => {
    const user = userEvent.setup()
    render(
      <ThemeProvider>
        <ThemeMenuButton />
        <Probe />
      </ThemeProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'Appearance' }))
    await user.click(screen.getByRole('menuitemradio', { name: 'Dark' }))
    expect(screen.getByText('dark dark')).toBeInTheDocument()
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    act(() => setDevice(false))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(readThemeChoice()).toBe('dark')
  })
})
