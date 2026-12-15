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

/** Live team schedule: who else has it open, and blocks someone else just moved. See src/data/cloud/live.ts. */
export { joinSchedule, scheduleViewers, subscribeViewers, isGlowing, glowSnapshot, subscribeGlow } from '../cloud/live'
