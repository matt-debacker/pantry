import type { PushMessage } from '../_shared/push.ts'

/** A batch on a member's digest, as claim_due_digests returns it. */
export interface DigestItem {
  name: string
  /** YYYY-MM-DD */
  expiry_date: string
}

const items = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`

/**
 * Builds the digest notification for `localDate` (the member's own date): only how many items
 * there are. Tapping it opens the pantry, which lists them as they are by then.
 */
export function digestMessage(digest: DigestItem[], localDate: string): PushMessage {
  // ISO dates sort as text.
  const expired = digest.filter((item) => item.expiry_date < localDate).length
  const soon = digest.length - expired
  const expireSoon = soon === 1 ? 'expires soon' : 'expire soon'
  const title =
    expired === 0
      ? `${items(soon)} ${expireSoon}`
      : soon === 0
        ? `${items(expired)} expired`
        : `${items(expired)} expired, ${soon} ${expireSoon}`
  return {
    title,
    body: 'Tap to see what to use soon.',
    topic: 'expiry-digest',
    kind: 'expiry_digest',
  }
}
