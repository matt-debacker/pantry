import type { Cook } from './types'

/** "Cooked 3 times, last on Dec 1 · 4.5★", or "Not cooked yet". */
export function cookSummary(cooks: Cook[]): string {
  if (cooks.length === 0) return 'Not cooked yet'
  const [y, m, d] = cooks[0].cookedOn.split('-').map(Number)
  const last = new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
  const times = cooks.length === 1 ? 'once' : `${cooks.length} times`
  const ratings = cooks.flatMap((c) => (c.rating === null ? [] : [c.rating]))
  const average = ratings.length
    ? ` · ${Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))}★`
    : ''
  return `Cooked ${times}, last on ${last}${average}`
}

/**
 * Reads an amount as typed in a recipe: "2", "1.5", "1,5", "1/2" or "1 1/2".
 * NaN when it isn't one of those.
 */
export function parseAmount(text: string): number {
  const value = text.trim().replace(',', '.')
  const mixed = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(value)
  if (mixed) {
    const [, whole, top, bottom] = mixed
    return Number(bottom) === 0 ? NaN : Number(whole ?? 0) + Number(top) / Number(bottom)
  }
  return /^\d*\.?\d+$/.test(value) ? Number(value) : NaN
}
