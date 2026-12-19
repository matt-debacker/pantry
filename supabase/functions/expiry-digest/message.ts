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
// Push messages are limited to about 4 KB, and notifications show only a few
// lines anyway, so each line names a few products and the body stays short.
const NAMES_PER_LINE = 5
const MAX_NAME_LENGTH = 40
const MAX_BODY_LENGTH = 1000

function namesLine(label: string, names: Set<string>): string {
  const shown = [...names]
    .slice(0, NAMES_PER_LINE)
    .map((name) =>
      name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name,
    )
  const more = names.size - shown.length
  return `${label}: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}`
}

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
  const body = [...groups].map(([label, names]) => namesLine(label, names)).join('\n')
  return {
    title: `Shelf To Table: ${title}`,
    body: [...body].slice(0, MAX_BODY_LENGTH).join(''),
    url: '/',
  }
}
