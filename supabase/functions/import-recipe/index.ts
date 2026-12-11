// Supabase Edge Function (Deno): recipe import from a website link (#14).
// The app calls it with { url }; it answers { recipe } or { error }.
import { handleImport } from './handler.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')
// Supabase provides both; without them every call would look signed out.
if (!SUPABASE_URL || !SUPABASE_ANON_KEY)
  throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set')

/** Asks Supabase Auth whose token this is; the anon key alone isn't a signed-in user. */
async function isSignedIn(authorization: string): Promise<boolean> {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: SUPABASE_ANON_KEY! },
  })
  return response.ok
}

async function resolveHost(host: string): Promise<string[]> {
  const lookups = await Promise.allSettled([
    Deno.resolveDns(host, 'A'),
    Deno.resolveDns(host, 'AAAA'),
  ])
  return lookups.flatMap((lookup) => (lookup.status === 'fulfilled' ? lookup.value : []))
}

Deno.serve((request) => handleImport(request, { fetch, isSignedIn, resolveHost }))
