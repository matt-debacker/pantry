import type { DigestClient } from '@shelftotable/core/digest/digestClient'
import { platform } from '../platform'

/**
 * Saves this phone to the signed-in account, asking to show notifications if iOS hasn't asked yet.
 * Safe to repeat: a phone keeps its token, and saving moves it over from anyone who used it before.
 * Does nothing in a browser.
 */
export async function registerPhone(client: DigestClient): Promise<void> {
  if (platform.nativePush) await client.saveDeviceToken(await platform.nativePush.register())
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
