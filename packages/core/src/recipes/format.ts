import { roundTo3Decimals } from '../lib/round'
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

/**
 * A typed amount as it will be saved: null when left empty, otherwise rounded to 3 decimals like
 * the database column. NaN when it isn't an amount above 0.
 */
export function amountToSave(text: string): number | null {
  if (!text.trim()) return null
  const amount = roundTo3Decimals(parseAmount(text))
  return Number.isFinite(amount) && amount > 0 ? amount : NaN
}
