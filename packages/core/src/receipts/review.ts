import type { ReceiptLine, ReceiptReply } from '../../../../supabase/functions/_shared/receipt.ts'
import { daysUntil, toISODate, toLocalDate } from '../inventory/dates'
import { guessCategoryFromName } from '../inventory/guessCategory'
import { convert } from '../inventory/reference'
import type { Category, Product, ReceiptMatch, Reference, Unit } from '../inventory/types'
import { roundTo3Decimals } from '../lib/round'
import { looselyMatches, sameFood } from '../recipes/stock'
import type { ShoppingLine } from '../shopping/lines'

/**
 * Where a row goes in the review:
 * - unsure: needs a look, as Claude guessed or something is missing
 * - ready: food that can be added as it is
 * - other: not food, so it isn't added unless the person wants it
 */
export type RowGroup = 'unsure' | 'ready' | 'other'

/** One thing bought, for the person to check. Identical lines are one row. */
export interface ReceiptRow {
  id: string
  group: RowGroup
  /** As printed, to compare with the paper. */
  receiptText: string
  /** What to remember the fixed row by; none when its line couldn't be read. */
  receiptKeys: string[]
  /** The household's own name for it when it is known; empty when it couldn't be read. */
  name: string
  /** Null when neither Claude nor the name settles it. */
  category: string | null
  quantity: number
  unit: string
}

export interface ReceiptReview {
  store: string | null
  /** Null when no date is printed, or it can't be right. */
  purchasedOn: string | null
  rows: ReceiptRow[]
}

/** A date longer ago than this is more likely misread, and would make everything look expired. */
const OLDEST_RECEIPT_DAYS = 60

/**
 * What a line is remembered by: its text without what changes with every visit, which is a weight
 * ("BANANAS 0.812 KG"), a number bought ("4 @ 0.99") and a price. Sizes such as "2L" stay.
 */
export function receiptKey(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/[\s,]*\b\d+\s*(@|[x×]\s*\d+[.,]\d{2}\b).*$/, '')
    .replace(/[\s,]*\b\d+[.,]\d{2,3}\s*(kg|lbs?)\b.*$/, '')
    .replace(/\s+\d+[.,]\d{2}$/, '')
    .trim()
    .slice(0, 200)
}

/** The unit written as its code or label, if stock can be counted in it. */
function stockUnitNamed(text: string | null, units: Unit[]): Unit | undefined {
  const wanted = text?.trim().toLowerCase()
  return units.find(
    (u) =>
      u.forInventory && [u.code, u.label, u.labelOne].some((name) => name.toLowerCase() === wanted),
  )
}

/** A metric amount in the unit people would say it in: 812 g rather than 0.812 kg, and 1 kg. */
function readable(quantity: number, unit: string): { quantity: number; unit: string } {
  for (const [small, large] of [
    ['g', 'kg'],
    ['ml', 'L'],
  ]) {
    if (unit === small && quantity >= 1000)
      return { quantity: roundTo3Decimals(quantity / 1000), unit: large }
    if (unit === large && quantity < 1)
      return { quantity: roundTo3Decimals(quantity * 1000), unit: small }
  }
  return { quantity: roundTo3Decimals(quantity), unit }
}

/**
 * How much was bought, for the pantry: 2 packages of 500 g are 1 kg, and 4 cans stay 4 cans.
 * `clear` is false when the line's own amount made no sense, so that someone looks at it.
 */
function amountBought(line: ReceiptLine, units: Unit[]) {
  const clear = roundTo3Decimals(line.quantity) > 0
  const count = clear ? line.quantity : 1
  const unit = stockUnitNamed(line.unit, units)
  // Cans and jars, or a weight. "count" says no more than no unit does.
  if (unit && unit.code !== 'count') return { ...readable(count, unit.code), clear }
  const packageUnit = stockUnitNamed(line.packageUnit, units)
  if (packageUnit && line.packageSize && roundTo3Decimals(line.packageSize * count) > 0)
    return { ...readable(line.packageSize * count, packageUnit.code), clear }
  return {
    quantity: roundTo3Decimals(count),
    unit: 'count',
    clear: clear && (!line.unit || !!unit),
  }
}

/** Adds a row to an earlier one for the same thing, if their amounts add up. */
function merge(into: ReceiptRow, row: ReceiptRow, units: Unit[]): ReceiptRow | null {
  const same =
    into.group === row.group &&
    row.group !== 'unsure' &&
    into.category === row.category &&
    into.name.trim().toLowerCase() === row.name.trim().toLowerCase()
  if (!same) return null
  const unitOf = (code: string) => units.find((u) => u.code === code)
  const [from, to] = [unitOf(row.unit), unitOf(into.unit)]
  const more = from && to ? convert(row.quantity, from, to) : null
  if (more === null) return null
  return {
    ...into,
    ...readable(into.quantity + more, into.unit),
    receiptText: `${into.receiptText} + ${row.receiptText}`,
    receiptKeys: [...new Set([...into.receiptKeys, ...row.receiptKeys])],
  }
}

/** "SPAGHETTI 500G + SPAGHETTI 500G" said shorter: "SPAGHETTI 500G (2 lines)". */
function shortText(text: string): string {
  const parts = text.split(' + ')
  const all = new Set(parts)
  return all.size === 1 && parts.length > 1 ? `${parts[0]} (${parts.length} lines)` : text
}

/** What Claude read, matched to the household's products and ready to check. */
export function reviewReceipt(
  receipt: ReceiptReply,
  {
    products,
    matches,
    reference: { units, categories },
    today = new Date(),
  }: {
    products: Product[]
    matches: ReceiptMatch[]
    reference: Reference
    today?: Date
  },
): ReceiptReview {
  const remembered = new Map(matches.map((m) => [m.receiptKey, m.productId]))
  // The household's own products win over shared ones.
  const ownFirst = [
    ...products.filter((p) => p.householdId !== null),
    ...products.filter((p) => p.householdId === null),
  ]

  const rows: ReceiptRow[] = []
  receipt.lines.forEach((line, index) => {
    const read = line.name.replace(/\s+/g, ' ').trim()
    // The text of a line nobody could read may fit another food next time.
    const key = read ? receiptKey(line.receiptText) : ''
    const known = key ? products.find((p) => p.id === remembered.get(key)) : undefined
    const wanted = read.toLowerCase()
    const product =
      known ??
      (read
        ? (ownFirst.find((p) => p.name.trim().toLowerCase() === wanted) ??
          ownFirst.find((p) => sameFood(read, p.name)))
        : undefined)
    const name = product?.name ?? read
    const category =
      product?.category ??
      categories.find((c) => c.code === line.category)?.code ??
      guessCategoryFromName(name, categories)
    const { clear, ...amount } = amountBought(line, units)
    const settled = name !== '' && category !== null && clear && (known || !line.unsure)
    const row: ReceiptRow = {
      id: String(index),
      // Something added before is wanted in the pantry, food or not.
      group: !line.isFood && !known ? 'other' : settled ? 'ready' : 'unsure',
      receiptText: line.receiptText.trim(),
      receiptKeys: key ? [key] : [],
      name,
      category,
      ...amount,
    }
    for (const [i, earlier] of rows.entries()) {
      const merged = merge(earlier, row, units)
      if (merged) {
        rows[i] = merged
        return
      }
    }
    rows.push(row)
  })

  return {
    store: receipt.store?.trim() || null,
    purchasedOn: believableDate(receipt.purchasedOn, today),
    rows: rows.map((row) => ({ ...row, receiptText: shortText(row.receiptText) })),
  }
}

/** The date, if it is a real one in the last few weeks. */
function believableDate(date: string | null, today: Date): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  // The 31st of February would roll over to another date.
  if (toISODate(toLocalDate(date)) !== date) return null
  const days = daysUntil(date, today)
  return days <= 0 && days >= -OLDEST_RECEIPT_DAYS ? date : null
}

/**
 * The shopping list lines that something bought covers, still to buy or already ticked: "milk" is
 * covered by whole milk. A line that is clearly another kind of food is not: "butter" isn't covered
 * by peanut butter.
 */
export function linesCovered(
  bought: { name: string; category: string },
  lines: ShoppingLine[],
  products: Product[],
  categories: Category[],
): ShoppingLine[] {
  return lines.filter((line) => {
    if (!looselyMatches(line.name, bought.name)) return false
    const own = products.find((p) => p.name.trim().toLowerCase() === line.name.trim().toLowerCase())
    const category = own?.category ?? guessCategoryFromName(line.name, categories)
    return !category || !bought.category || category === bought.category
  })
}
