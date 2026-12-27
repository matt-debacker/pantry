/** A batch on a member's digest, as claim_due_digests returns it. */
export interface DigestItem {
  name: string
  /** YYYY-MM-DD */
  expiry_date: string
}

/** What the phone or browser shows. `url` is opened when the notification is tapped. */
export interface DigestMessage {
  title: string
  body: string
  url: string
}

const items = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`

/**
 * Builds the digest notification for `localDate` (the member's own date): only how many items
 * there are. claim_due_digests saves the list itself for the app's Notifications screen.
 */
export function digestMessage(digest: DigestItem[], localDate: string): DigestMessage {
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
  return { title, body: 'Tap to see the list.', url: '/' }
}
