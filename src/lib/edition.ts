/**
 * Which build this is.
 *
 * - `beta` (beta.divprojmgmt.com, and `npm run dev`): real use. Starts with no demo data and
 *   only the features switched on in `src/app/features.ts`.
 * - `demo`: the exec demo with sample data and every feature. Tests run as `demo` so the
 *   suite keeps covering every screen. Set VITE_EDITION=demo to run it locally.
 */
export type Edition = 'beta' | 'demo'

export const EDITION: Edition = import.meta.env.VITE_EDITION === 'demo' || import.meta.env.MODE === 'test' ? 'demo' : 'beta'

export const isBeta = () => EDITION === 'beta'
