import {
  compareByExpiry,
  daysUntil,
  defaultExpiryDate,
  describeExpiry,
  expiryStatus,
  subtractQuantity,
} from './dates'
import type { Item } from './types'

const today = new Date(2026, 11, 6) // Dec 6, 2026

describe('defaultExpiryDate', () => {
  it('adds the category shelf life to today', () => {
    expect(defaultExpiryDate('dairy', today)).toBe('2026-12-13')
    expect(defaultExpiryDate('meat_fish', today)).toBe('2026-12-09')
    expect(defaultExpiryDate('dry_goods', today)).toBe('2027-12-06')
  })
})

describe('expiry helpers', () => {
  it('counts days and labels status', () => {
    expect(daysUntil('2026-12-09', today)).toBe(3)
    expect(expiryStatus('2026-12-09', today)).toBe('soon')
    expect(expiryStatus('2026-12-10', today)).toBe('ok')
    expect(expiryStatus('2026-12-05', today)).toBe('expired')
    expect(expiryStatus(null, today)).toBe('none')
  })

  it('describes expiry in words', () => {
    expect(describeExpiry('2026-12-06', today)).toBe('Expires today')
    expect(describeExpiry('2026-12-07', today)).toBe('Expires tomorrow')
    expect(describeExpiry('2026-12-05', today)).toBe('Expired yesterday')
    expect(describeExpiry('2026-12-01', today)).toBe('Expired 5 days ago')
    expect(describeExpiry('2026-12-16', today)).toBe('Expires in 10 days')
  })

  it('sorts soonest first with undated items last', () => {
    const make = (name: string, expiryDate: string | null) => ({ name, expiryDate }) as Item
    const sorted = [make('c', null), make('b', '2026-12-20'), make('a', '2026-12-08')].sort(
      compareByExpiry,
    )
    expect(sorted.map((i) => i.name)).toEqual(['a', 'b', 'c'])
  })

  it('subtracts quantities without float noise and never below zero', () => {
    expect(subtractQuantity(1, 0.7)).toBe(0.3)
    expect(subtractQuantity(1, 5)).toBe(0)
  })
})
