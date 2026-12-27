import type { DigestClient } from '@shelftotable/core/digest/digestClient'
import { platform } from '../platform'

/** The push token last saved to an account, kept so signing out can remove it. */
const TOKEN_KEY = 'pantry.pushToken'

/** How long signing out waits for the server, so a poor connection doesn't hold it up. */
const FORGET_WAIT_MS = 3000

/**
 * Saves this phone to the signed-in account, asking to show notifications if iOS hasn't asked yet.
 * Safe to repeat: a phone keeps its token, and saving moves it over from anyone who used it before.
 * Does nothing in a browser.
 */
export async function registerPhone(client: DigestClient): Promise<void> {
  if (!platform.nativePush) return
  const token = await platform.nativePush.register()
  // Kept before saving, since a save can reach the server and still lose its answer.
  try {
    platform.storage().setItem(TOKEN_KEY, token)
  } catch {
    // Storage may be full. Signing out still turns notifications off on the phone itself.
  }
  await client.saveDeviceToken(token)
}

/**
 * The digest is switched on per account, so a new phone, or one that changed hands, can find it
 * already on. Run at sign-in, this gets the digest there without anyone opening its settings.
 */
export async function registerPhoneIfDigestIsOn(client: DigestClient): Promise<void> {
  if (!platform.nativePush) return
  const settings = await client.settings()
  if (settings?.enabled) await registerPhone(client)
}

/**
 * Takes this phone off the signed-in account, so the digest stops arriving on it. Run it before
 * signing out, while there is still a session. Never fails and never takes long: offline, the
 * token stays on the account, and `silencePhone` is what stops the digest.
 */
export async function forgetPhone(client: DigestClient): Promise<void> {
  if (!platform.nativePush) return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const token = platform.storage().getItem(TOKEN_KEY)
    if (!token) return
    await Promise.race([
      client.removeDeviceToken(token),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('No answer in time')), FORGET_WAIT_MS)
      }),
    ])
    platform.storage().removeItem(TOKEN_KEY)
  } catch (error) {
    console.error('Could not take this phone off the account', error)
  } finally {
    clearTimeout(timer)
  }
}

/** Has the phone itself refuse notifications while nobody is signed in. Needs no connection. */
export async function silencePhone(): Promise<void> {
  try {
    await platform.nativePush?.unregister()
  } catch (error) {
    console.error('Could not turn off notifications on this phone', error)
  }
}
