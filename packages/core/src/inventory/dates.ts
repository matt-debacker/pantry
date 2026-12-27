import { roundTo3Decimals } from '../lib/round'
import type { StockedBatch } from './types'

/** Formats a Date as a local YYYY-MM-DD string. */
export function toISODate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** The local midnight a YYYY-MM-DD date starts at. */
export function toLocalDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** The expiry date to pre-fill for a new batch, from its category's shelf life. */
export function defaultExpiryDate(shelfLifeDays: number, today: Date = new Date()): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  date.setDate(date.getDate() + shelfLifeDays)
  return toISODate(date)
}

/** Whole days from today until the expiry date (negative once expired). */
export function daysUntil(expiryDate: string, today: Date = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((toLocalDate(expiryDate).getTime() - start.getTime()) / 86_400_000)
}

export type ExpiryStatus = 'expired' | 'soon' | 'ok' | 'none'

/** "soon" matches the 3-day window used by the daily expiry digest. */
export function expiryStatus(expiryDate: string | null, today: Date = new Date()): ExpiryStatus {
  if (!expiryDate) return 'none'
  const days = daysUntil(expiryDate, today)
  if (days < 0) return 'expired'
  if (days <= 3) return 'soon'
  return 'ok'
}

export function describeExpiry(expiryDate: string | null, today: Date = new Date()): string {
  if (!expiryDate) return 'No expiry date'
  const days = daysUntil(expiryDate, today)
  if (days < -1) return `Expired ${-days} days ago`
  if (days === -1) return 'Expired yesterday'
  if (days === 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days} days`
}

/** Soonest-expiring first; items without a date go last. */
export function compareByExpiry(a: StockedBatch, b: StockedBatch): number {
  if (a.expiryDate === b.expiryDate) return a.product.name.localeCompare(b.product.name)
  if (!a.expiryDate) return 1
  if (!b.expiryDate) return -1
  return a.expiryDate < b.expiryDate ? -1 : 1
}

/** Subtracts without float noise (quantities are stored to 3 decimals). */
export function subtractQuantity(quantity: number, used: number): number {
  return Math.max(0, roundTo3Decimals(quantity - used))
}

/** A short label for a row's expiry pill: "Expired", "Today", "Tomorrow", "12 days". */
export function shortExpiry(expiryDate: string | null, today: Date = new Date()): string {
  if (!expiryDate) return ''
  const days = daysUntil(expiryDate, today)
  if (days < 0) return 'Expired'
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return `${days} days`
}
