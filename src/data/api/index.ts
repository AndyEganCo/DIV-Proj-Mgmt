/**
 * The app's data API. UI code imports from '@/data/api' only.
 * Today every function is backed by the demo store; a Supabase backed version
 * can replace each module without changing its signature.
 */
export * from './documents'
export * from './attachments'
export * from './capacity'
export * from './issueBoard'
export * from './issueDetail'
export * from './issues'
export * from './issueList'
export * from './lookups'
export * from './meeting'
export * from './notifications'
export * from './overview'
export * from './people'
export * from './projects'
export * from './punch'
export * from './requests'
export * from './revisions'
export * from './scheduling'
export * from './shipping'
export * from './shippingIntake'
export * from './receiving'
export * from './emailExtract'
export * from './session'
export { resetDemo, subscribe } from '../store'
export * from './trackerImport'
