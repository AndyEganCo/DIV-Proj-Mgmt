/**
 * The app's data API. UI code imports from '@/data/api' only.
 * Today every function is backed by the demo store; a Supabase backed version
 * can replace each module without changing its signature.
 */
export * from './attachments'
export * from './issues'
export * from './lookups'
export * from './notifications'
export * from './people'
export * from './projects'
export * from './session'
export { resetDemo, subscribe } from '../store'
