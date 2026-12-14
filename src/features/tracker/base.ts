import { useMatch } from 'react-router'

/** Path prefix of the standalone issue tracker. */
export const TRACKER_BASE = '/tracker'

/** True on any /tracker screen, so shared issue screens keep links inside the tracker. */
export function useInTracker() {
  return useMatch(`${TRACKER_BASE}/*`) !== null
}

/** '/tracker' inside the tracker, '' in the full Project Hub. Prefix issue links with it. */
export function useTrackerBase() {
  return useInTracker() ? TRACKER_BASE : ''
}
