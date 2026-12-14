/**
 * Password rules for the beta. They match the Supabase Auth settings (12 characters at least,
 * with lowercase, uppercase, a number and a symbol) and the admin-passwords Edge Function, so people see
 * the problem before the server refuses it.
 */
export const PASSWORD_MIN = 12
/** Supabase hashes with bcrypt, which reads at most 72 bytes */
export const PASSWORD_MAX = 72

const COMMON = ['password', 'welcome', 'diversified', 'qwerty', '123456', 'letmein', 'projecthub', 'changeme']

/** The first thing wrong with a new password, or null when it is fine. */
export function passwordProblem(password: string, email = ''): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9\s]/.test(password))
    return 'Use lowercase and uppercase letters, a number and a symbol such as ! or #.'
  const lower = password.toLowerCase()
  const local = email.split('@')[0]?.toLowerCase() ?? ''
  if (local.length >= 3 && lower.includes(local)) return 'Leave your email name out of the password.'
  if (COMMON.some((w) => lower.includes(w))) return 'Avoid common words such as password or diversified.'
  return null
}
