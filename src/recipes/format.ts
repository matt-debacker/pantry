import type { Cook } from './types'

/** A YYYY-MM-DD date as "Dec 1", in the person's locale. */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** "Cooked 3 times, last on Dec 1 · 4.5★", or "Not cooked yet". */
export function cookSummary(cooks: Cook[]): string {
  if (cooks.length === 0) return 'Not cooked yet'
  const times = cooks.length === 1 ? 'once' : `${cooks.length} times`
  const ratings = cooks.flatMap((c) => (c.rating === null ? [] : [c.rating]))
  const average = ratings.length
    ? ` · ${Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))}★`
    : ''
  return `Cooked ${times}, last on ${formatDate(cooks[0].cookedOn)}${average}`
}
