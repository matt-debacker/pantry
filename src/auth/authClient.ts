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
  /** Signs in through Apple's own sheet. Does nothing when the person closes it. iOS app only. */
  signInWithApple?(): Promise<void>
  /**
   * Signs out this device only. The saved sign-in is removed even when this throws, which means the
   * server wasn't told. That can take about 25 seconds offline, so don't make anyone wait for it.
   */
  signOut(): Promise<void>
}

/** Where Supabase sends people back after an email link or Google sign-in. */
const returnUrl = () => platform.authReturnUrl()

function check({ error }: { error: unknown }) {
  if (error) throw toError(error)
}

export function supabaseAuthClient(client: SupabaseClient): AuthClient {
  const { askApple } = platform
  return {
    signInWithApple:
      askApple &&
      (async () => {
        const credential = await askApple()
        if (!credential) return
        const { identityToken, nonce, fullName } = credential
        check(
          await client.auth.signInWithIdToken({ provider: 'apple', token: identityToken, nonce }),
        )
        if (!fullName) return
        // The person is signed in by now, so a name that can't be saved is not a failed sign-in.
        const { error } = await client.auth.updateUser({ data: { full_name: fullName } })
        if (error) console.error('Could not save the name from Apple', error)
      }),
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
      check(await client.auth.signOut({ scope: 'local' }))
    },
  }
}
