import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getCurrentUserId, listUsers } from '@/data/api'
import { renderApp } from '@/test/render'
import { getTourStep } from '../state'
import { TOUR_STEPS } from '../steps'

describe('guided tour', () => {
  it('starts from the sign in screen and walks persona by persona to the roadmap', async () => {
    const user = userEvent.setup()
    await renderApp('/sign-in', null)
    await user.click(await screen.findByRole('button', { name: /Take the guided tour/ }))

    const tour = await screen.findByRole('region', { name: 'Guided tour' })
    expect(within(tour).getByText(`Guided tour, step 1 of ${TOUR_STEPS.length}`)).toBeInTheDocument()
    expect(getCurrentUserId()).toBe('u-marcus-bell')

    for (let i = 1; i < TOUR_STEPS.length; i++) {
      await user.click(within(screen.getByRole('region', { name: 'Guided tour' })).getByRole('button', { name: /Next/ }))
      // The tour card can remount while the layout follows a persona switch, so wait for it to settle
      await waitFor(() => expect(screen.getByText(`Guided tour, step ${i + 1} of ${TOUR_STEPS.length}`)).toBeInTheDocument())
      expect(getCurrentUserId()).toBe(TOUR_STEPS[i].userId)
      const name = (await listUsers()).find((u) => u.id === TOUR_STEPS[i].userId)!.name
      // The app header follows the persona switch
      await waitFor(() => expect(screen.getByRole('button', { name: 'Account' })).toHaveTextContent(name))
      await waitFor(() => expect(within(screen.getByRole('region', { name: 'Guided tour' })).getByText(`Signed in as ${name}`)).toBeInTheDocument())
    }
    expect(await screen.findByText('Phase 1. Issue tracker')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Finish' }))
    expect(screen.queryByRole('region', { name: 'Guided tour' })).not.toBeInTheDocument()
    expect(getTourStep()).toBeNull()
  })

  it('goes back a step and can be ended early', async () => {
    const user = userEvent.setup()
    await renderApp('/sign-in', null)
    await user.click(await screen.findByRole('button', { name: /Take the guided tour/ }))
    await user.click(await screen.findByRole('button', { name: /Next/ }))
    expect(await screen.findByText(/step 2 of/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(await screen.findByText(/step 1 of/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'End the tour' }))
    expect(screen.queryByRole('region', { name: 'Guided tour' })).not.toBeInTheDocument()
  })

  it('opens the late shipment as the install lead', () => {
    const step = TOUR_STEPS.find((s) => s.userId === 'u-wes-harlan')!
    expect(typeof step.to === 'function' && step.to([{ key: 'late-shipment', title: '', detail: '', to: '/x', active: true }])).toBe('/x')
  })
})
