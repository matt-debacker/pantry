/** What the phone shows. Tapping it opens the app's Notifications screen, unless `kind` says otherwise. */
export interface PushMessage {
  title: string
  body: string
  /** A newer message replaces an undelivered older one on the same topic. At most 64 bytes. */
  topic: string
  /** Tells the app what was tapped. A digest opens the pantry's Use soon. */
  kind?: 'expiry_digest'
}

/** An iPhone signed up for notifications. */
export interface PushTarget {
  /** The app's push token on that phone. */
  token: string
  user_id: string
}

/**
 * `gone`: the phone no longer takes notifications from the app.
 * `failed`: worth another try (Apple down, rate limited, network).
 * `rejected`: Apple refused this message, so trying again won't help.
 */
export type PushResult = 'sent' | 'gone' | 'failed' | 'rejected'

/** Finds people's iPhones, and sends to them. */
export interface PushSender {
  pushTargets: (userIds: string[]) => Promise<PushTarget[]>
  sendPush: (target: PushTarget, message: PushMessage) => Promise<PushResult>
  removePushTargets: (tokens: string[]) => Promise<void>
}
