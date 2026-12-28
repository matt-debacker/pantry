import { Capacitor } from '@capacitor/core'
import { nativePlatform } from './native'
import { resetPageHold, watchKeyboardToolbar } from './pageHold'
import { webPlatform } from './web'

export type { Platform } from './platform'

if (Capacitor.isNativePlatform()) {
  resetPageHold()
  watchKeyboardToolbar()
}

/** The platform this build runs on: the iOS app inside its Capacitor shell, or the browser. */
export const platform = Capacitor.isNativePlatform() ? nativePlatform : webPlatform
