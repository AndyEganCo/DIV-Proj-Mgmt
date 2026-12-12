import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { getCurrentUser } from '@/data/api'
import { useTourStep } from './state'
import { TOUR_STEPS } from './steps'
import { useTourNavigation } from './useTour'

/** Outline around the step's highlight target, tracked as the page moves. */
function Highlight({ selector }: { selector: string }) {
  const [box, setBox] = useState<DOMRect | null>(null)
  useEffect(() => {
    let scrolled = false
    const measure = () => {
      const el = document.querySelector(selector)
      // Bring the target into view once, the first time it shows up
      if (el && !scrolled) {
        scrolled = true
        el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      }
      setBox(el ? el.getBoundingClientRect() : null)
    }
    measure()
    const t = window.setInterval(measure, 400)
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [selector])
  if (!box || !box.width) return null
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-40 rounded-2xl ring-4 ring-div-blue/70 transition-all"
      style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }}
    />
  )
}

/** The guided tour card. Shows on every app screen while a tour is running. */
export function DemoTour() {
  const step = useTourStep()
  const go = useTourNavigation()
  if (step === null || step >= TOUR_STEPS.length) return null
  const s = TOUR_STEPS[step]
  const user = getCurrentUser()
  const last = step === TOUR_STEPS.length - 1

  return (
    <>
      {s.highlight && <Highlight selector={s.highlight} />}
      {/* Room at the bottom of the page on a phone, so the card never hides the last rows */}
      <div aria-hidden className="h-64 md:hidden" />
      <section
        aria-label="Guided tour"
        className="bg-div-hero fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 rounded-3xl p-5 text-white shadow-2xl ring-1 ring-white/10 sm:inset-x-auto sm:right-6 sm:w-96 md:bottom-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-white/60 uppercase">
          <span>
            Guided tour, step {step + 1} of {TOUR_STEPS.length}
          </span>
          <span className="flex-1" />
          <button aria-label="End the tour" className="rounded-full p-1 hover:bg-white/10" onClick={() => void go(null)}>
            <X className="size-4" />
          </button>
        </div>
        <h2 className="font-display mt-2 text-lg font-bold">{s.title}</h2>
        <p className="mt-1 text-sm text-white/80">{s.body}</p>
        {user && (
          <div className="mt-3 flex items-center gap-2 text-xs text-white/60">
            <UserAvatar user={user} className="size-6 text-[10px]" />
            Signed in as {user.name}
          </div>
        )}
        <div className="mt-4 flex items-center gap-2">
          <div className="flex flex-1 gap-1" aria-hidden>
            {TOUR_STEPS.map((_, i) => (
              <span key={i} className={i <= step ? 'h-1.5 w-4 rounded-full bg-div-blue' : 'h-1.5 w-4 rounded-full bg-white/20'} />
            ))}
          </div>
          {step > 0 && (
            <Button size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={() => void go(step - 1)}>
              <ArrowLeft /> Back
            </Button>
          )}
          <Button size="sm" onClick={() => void go(last ? null : step + 1)}>
            {last ? 'Finish' : 'Next'} {!last && <ArrowRight />}
          </Button>
        </div>
      </section>
    </>
  )
}
