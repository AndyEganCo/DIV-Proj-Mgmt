import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { getCurrentUserId, getDemoStory, signInAs } from '@/data/api'
import { setTourStep } from './state'
import { TOUR_STEPS } from './steps'

/** Moves the tour to a step: signs in as that step's persona, then opens its page. */
export function useTourNavigation() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  return async (step: number | null) => {
    if (step === null || step >= TOUR_STEPS.length) {
      setTourStep(null)
      return
    }
    const s = TOUR_STEPS[Math.max(0, step)]
    if (getCurrentUserId() !== s.userId) {
      await signInAs(s.userId)
      // Most queries are keyed without the person, so a persona switch refetches everything
      await queryClient.resetQueries()
    }
    const to = typeof s.to === 'string' ? s.to : s.to(await getDemoStory())
    setTourStep(Math.max(0, step))
    navigate(to)
  }
}
