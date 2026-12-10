import { compareByExpiry, subtractQuantity } from './dates'
import { unitFactor } from './reference'
import type { StockedBatch, Unit } from './types'

/** What happens to one batch when food is used: its new quantity, 0 meaning remove it. */
export interface BatchChange {
  batch: StockedBatch
  left: number
}

/**
 * Works out how "Used some" comes off the inventory. The amount (in the chosen
 * batch's unit) comes off that batch first. Anything left over spills into the
 * product's other batches, soonest-expiring first, converting units where they
 * convert, including the product's own pack (1 box = 20 bags). Batches in a
 * unit that can't convert (cans vs g) are skipped. If the
 * amount is more than everything in stock, every batch it can reach is emptied.
 */
export function planConsumption(
  chosen: StockedBatch,
  amount: number,
  batches: StockedBatch[],
  units: Unit[],
): BatchChange[] {
  const others = batches
    .filter((b) => b.productId === chosen.productId && b.id !== chosen.id)
    // Same order as the use_some database function: expiry, then oldest first.
    .sort((a, b) => compareByExpiry(a, b) || a.createdAt.localeCompare(b.createdAt))

  /** How many of a batch's units make one of the chosen batch's units, or null if they don't convert. */
  const factor = (batch: StockedBatch) =>
    batch === chosen ? 1 : unitFactor(chosen.unit, batch.unit, units, chosen.product.pack)

  const changes: BatchChange[] = []
  // Still to take off, in the chosen batch's unit. Kept unrounded so converting
  // back and forth between units can't leave rounding dust.
  let remaining = amount

  for (const batch of [chosen, ...others]) {
    const f = factor(batch)
    if (f === null) continue
    const wanted = remaining * f
    if (Math.round(wanted * 1000) <= 0) break
    const left = subtractQuantity(batch.quantity, wanted)
    changes.push({ batch, left })
    if (left > 0) break
    remaining -= batch.quantity / f
  }

  return changes
}

/**
 * Takes an amount (in any unit that converts) off one product's batches,
 * soonest-expiring first (undated last, then oldest), as the use_product
 * database function does. Batches that don't convert are skipped, and running
 * out of stock just stops. `batches` must all be the same product's.
 */
export function planProductUse(
  batches: StockedBatch[],
  amount: number,
  unit: string,
  units: Unit[],
): BatchChange[] {
  const ordered = [...batches].sort(
    (a, b) =>
      (a.expiryDate ?? '9999-99-99').localeCompare(b.expiryDate ?? '9999-99-99') ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  )
  const changes: BatchChange[] = []
  let remaining = amount
  for (const batch of ordered) {
    const f = unitFactor(unit, batch.unit, units, batch.product.pack)
    if (f === null) continue
    const wanted = remaining * f
    if (Math.round(wanted * 1000) <= 0) break
    const left = subtractQuantity(batch.quantity, wanted)
    changes.push({ batch, left })
    if (left > 0) break
    remaining -= batch.quantity / f
  }
  return changes
}
