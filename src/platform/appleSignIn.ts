import { registerPlugin } from '@capacitor/core'
import type { AppleCredential } from './platform'

/** The iOS app's own plugin, in `ios/App/App/AppleSignInPlugin.swift`. */
interface AppleSignInPlugin {
  authorize(): Promise<{
    cancelled?: boolean
    identityToken?: string
    nonce?: string
    authorizationCode?: string
    fullName?: string
  }>
}

const AppleSignIn = registerPlugin<AppleSignInPlugin>('AppleSignIn')

/** Opens Apple's sign-in sheet. Null when the person closes it. */
export async function askApple(): Promise<AppleCredential | null> {
  const { cancelled, identityToken, nonce, authorizationCode, fullName } =
    await AppleSignIn.authorize()
  if (cancelled) return null
  if (!identityToken || !nonce) throw new Error("Apple didn't return a sign-in. Try again.")
  return { identityToken, nonce, authorizationCode, fullName }
}
