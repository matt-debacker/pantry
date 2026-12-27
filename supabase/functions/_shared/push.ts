/** What the phone or browser shows. */
export interface PushMessage {
  title: string
  body: string
  /** Opened when the notification is tapped in a browser; the iPhone app opens its Notifications screen. */
  url: string
  /** A newer message replaces an undelivered older one on the same topic. At most 32 letters, digits, - or _. */
  topic: string
}

export interface PushTarget {
  /** A web push address, or an iPhone's device token when `kind` is 'apns'. */
  endpoint: string
  user_id: string
  p256dh: string
  auth: string
  /** Defaults to 'web'. */
  kind?: 'web' | 'apns'
}

/**
 * `gone`: the browser or phone withdrew the subscription for good.
 * `failed`: worth another try (push service down, rate limited, network).
 * `rejected`: the push service refused this message, so trying again won't help.
 */
export type PushResult = 'sent' | 'gone' | 'failed' | 'rejected'

/** Sorts a push service's error status into a PushResult. */
export function pushResultForStatus(status: number): Exclude<PushResult, 'sent'> {
  if (status === 404 || status === 410) return 'gone'
  if (status === 429 || status >= 500) return 'failed'
  return 'rejected'
}

/** Finds people's browsers and phones, and sends to them. */
export interface PushSender {
  pushTargets: (userIds: string[]) => Promise<PushTarget[]>
  sendPush: (target: PushTarget, message: PushMessage) => Promise<PushResult>
  removePushTargets: (endpoints: string[]) => Promise<void>
}
