import { webPlatform } from './web'

export type { Platform } from './platform'

/** The platform this build runs on. A native shell would pick its own here. */
export const platform = webPlatform
