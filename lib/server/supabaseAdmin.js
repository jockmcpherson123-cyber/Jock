// Shared service-role Supabase client for server routes.
//
// The service-role key bypasses row-level security, so this must only ever be
// imported from server code (API routes / server actions) — never from a
// component that ships to the browser.
//
// Returns a fresh client, or `null` when the environment isn't configured
// (e.g. a preview/build without secrets). Callers already handle the null by
// degrading gracefully, so this keeps that contract rather than throwing.
//
// Auth options are fixed to persistSession:false + autoRefreshToken:false:
// there is no browser storage and no user session server-side, so both are
// unnecessary — this is the correct shape for every service-role caller.
import { createClient } from '@supabase/supabase-js'

export function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
