/** Beta sign in and saving to Supabase. See src/data/cloud/sync.ts. */
export { passwordProblem, PASSWORD_MIN } from '@/lib/password'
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
  signInWithPassword,
  sendPasswordSetupLink,
  verifyPasswordSetupCode,
  markSettingPassword,
  isSettingPassword,
  subscribeSettingPassword,
  changeMyPassword,
  adminSetPassword,
  startCloud,
  subscribeCloud,
  type CloudStatus,
} from '../cloud/sync'
