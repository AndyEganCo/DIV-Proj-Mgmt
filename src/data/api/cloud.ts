/** Beta sign in and saving to Supabase. See src/data/cloud/sync.ts. */
export {
  clearCloudError,
  cloudConfigured,
  cloudSignOut,
  confirmEmailLink,
  readConfirmLink,
  verifySignInCode,
  type ConfirmType,
  getCloudState,
  sendSignInLink,
  startCloud,
  subscribeCloud,
  type CloudStatus,
} from '../cloud/sync'
