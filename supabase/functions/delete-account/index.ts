// Supabase Edge Function (Deno): deletes the signed-in person's account (#153).
// See docs/supabase-setup.md for the Apple key it needs to end Sign in with Apple access.
import { createClient } from '@supabase/supabase-js'
import { handleDeleteAccount, type Deps } from './handler.ts'
import { appleConfigFromEnv, revokeApple } from './revokeApple.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

const apple = appleConfigFromEnv(env)
if (!apple) console.error('The Sign in with Apple key is not set, so Apple access is not revoked')

const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})

const deps: Deps = {
  personFor: async (authorization) => {
    const { data, error } = await supabase.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
    if (error?.code === 'user_not_found') return 'deleted'
    // A refused token has a 4xx status; anything else means Auth couldn't be asked.
    if (error && !(error.status && error.status < 500)) throw error
    if (!data.user) return null
    const identity = data.user.identities?.find(({ provider }) => provider === 'apple')
    const sub: unknown = identity?.identity_data?.sub
    return { id: data.user.id, appleUserId: typeof sub === 'string' ? sub : null }
  },
  deleteAccount: async (userId, alsoRecipes) => {
    const { error } = await supabase.rpc('delete_account', {
      member: userId,
      also_recipes: alsoRecipes,
    })
    if (error) throw error
  },
  revokeApple: async (code, appleUserId) =>
    apple !== null && (await revokeApple(apple, code, appleUserId)),
}

Deno.serve((request) => handleDeleteAccount(request, deps))
