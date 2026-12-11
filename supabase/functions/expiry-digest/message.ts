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

const DAY_MS = 24 * 60 * 60 * 1000

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

function whenLabel(daysLeft: number): string {
  if (daysLeft < 0) return 'Expired'
  if (daysLeft === 0) return 'Today'
  if (daysLeft === 1) return 'Tomorrow'
  return `In ${daysLeft} days`
}

/**
 * Builds the digest notification for `localDate` (the member's own date). Items
 * arrive soonest first; each line groups them by when they expire, naming a
 * product once even when several batches of it are due.
 */
export function digestMessage(items: DigestItem[], localDate: string): DigestMessage {
  const groups = new Map<string, Set<string>>()
  let expired = 0
  for (const item of items) {
    const daysLeft = daysBetween(localDate, item.expiry_date)
    if (daysLeft < 0) expired += 1
    const label = whenLabel(daysLeft)
    groups.set(label, (groups.get(label) ?? new Set()).add(item.name))
  }
  const soon = items.length - expired
  const title = [
    expired > 0 ? `${expired} expired` : null,
    soon > 0 ? `${soon} expiring soon` : null,
  ]
    .filter(Boolean)
    .join(', ')
  const body = [...groups].map(([label, names]) => `${label}: ${[...names].join(', ')}`)
  return { title: `Pantry: ${title}`, body: body.join('\n'), url: '/' }
}
