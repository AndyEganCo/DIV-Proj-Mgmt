import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getMyEmailPrefs, normalizeEmailPrefs } from '@/data/api'
import { renderApp } from '@/test/render'

describe('email notification settings', () => {
  it('treats missing or odd settings as on, and only false as off', () => {
    expect(normalizeEmailPrefs(null)).toEqual({ enabled: true, created: true, assigned: true, mentioned: true, status: true, closed: true })
    expect(normalizeEmailPrefs({ email: { status: false, closed: 'no', enabled: true } })).toMatchObject({ status: false, closed: true, enabled: true })
  })

  it('turns one email off and saves it', async () => {
    const user = userEvent.setup()
    await renderApp('/settings/email')
    expect(await screen.findByRole('heading', { name: 'Email notifications' })).toBeInTheDocument()
    const status = await screen.findByRole('switch', { name: 'Status changes' })
    expect(status).toBeChecked()
    await user.click(status)
    await waitFor(async () => expect((await getMyEmailPrefs()).status).toBe(false))
    expect(screen.getByRole('switch', { name: 'Assigned to me' })).toBeChecked()
  })

  it('the main switch turns every email off', async () => {
    const user = userEvent.setup()
    await renderApp('/settings/email')
    await user.click(await screen.findByRole('switch', { name: 'Email me about issues' }))
    await waitFor(async () => expect((await getMyEmailPrefs()).enabled).toBe(false))
    expect(screen.getByRole('switch', { name: 'Mentioned in a comment' })).toBeDisabled()
  })
})
