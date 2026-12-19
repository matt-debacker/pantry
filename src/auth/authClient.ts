import type { SupabaseClient } from '@supabase/supabase-js'
import { platform } from '../platform'
import { toError } from '@shelftotable/core/lib/supabaseError'

/**
 * The sign-in actions the screens need. Wrapping Supabase Auth behind this
 * keeps the screens testable without a real project.
 */
export interface AuthClient {
  /** Emails a sign-in link that also carries a one-time code. */
  sendEmailLink(email: string): Promise<void>
  /** Signs in with the code from the email, for when the link opens another browser. */
  verifyEmailCode(email: string, code: string): Promise<void>
  /** Leaves the app for Google's sign-in page and comes back signed in. */
  signInWithGoogle(): Promise<void>
  signOut(): Promise<void>
}

/** Where Supabase sends people back after an email link or Google sign-in. */
const returnUrl = () => platform.authReturnUrl()

function check({ error }: { error: unknown }) {
  if (error) throw toError(error)
}

export function supabaseAuthClient(client: SupabaseClient): AuthClient {
  return {
    async sendEmailLink(email) {
      check(
        await client.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: returnUrl(), shouldCreateUser: true },
        }),
      )
    },
    async verifyEmailCode(email, code) {
      check(await client.auth.verifyOtp({ email, token: code, type: 'email' }))
    },
    async signInWithGoogle() {
      // Where the page can't replace this one (the iOS app), take its address and open it elsewhere.
      const openElsewhere = platform.openAuthPage
      const result = await client.auth.signInWithOAuth({
        provider: 'google',
        options: openElsewhere
          ? { redirectTo: returnUrl(), skipBrowserRedirect: true }
          : { redirectTo: returnUrl() },
      })
      check(result)
      if (openElsewhere && result.data?.url) await openElsewhere(result.data.url)
    },
    async signOut() {
      check(await client.auth.signOut())
    },
  }
}
