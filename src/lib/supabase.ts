import { platform } from '../platform'
import { createClient } from '@supabase/supabase-js'
import { fetchUnlessOffline } from '@shelftotable/core/lib/connection'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/** True when the Supabase env vars are set (see .env.example). */
export const isSupabaseConfigured = Boolean(url && anonKey)

/**
 * Shared Supabase client. Row-level security in Postgres scopes every query
 * to the signed-in user's household, so the browser talks to the database directly.
 */
export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: { flowType: platform.authFlow },
      global: { fetch: fetchUnlessOffline },
    })
  : null
