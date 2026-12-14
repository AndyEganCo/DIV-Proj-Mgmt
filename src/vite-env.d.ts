interface ImportMetaEnv {
  /** `demo` builds the exec demo. Anything else (or unset) builds the beta. */
  readonly VITE_EDITION?: string
  /** Supabase project URL for the beta, for example https://xyz.supabase.co */
  readonly VITE_SUPABASE_URL?: string
  /** Supabase publishable (anon) key. Safe in the browser: row level security protects the data. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}
