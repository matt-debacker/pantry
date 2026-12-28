import { Capacitor } from '@capacitor/core'
import { nativePlatform } from './native'
import { resetPageHold } from './pageHold'
import { webPlatform } from './web'

export type { Platform } from './platform'

if (Capacitor.isNativePlatform()) resetPageHold()

/** The platform this build runs on: the iOS app inside its Capacitor shell, or the browser. */
export const platform = Capacitor.isNativePlatform() ? nativePlatform : webPlatform
