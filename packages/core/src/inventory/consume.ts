import { roundTo3Decimals } from '../lib/round'
import { compareByExpiry, subtractQuantity } from './dates'
import { unitFactor } from './reference'
import type { StockedBatch, Unit } from './types'

/** What happens to one batch when food is used: its new quantity, 0 meaning remove it. */
export interface BatchChange {
  batch: StockedBatch
  left: number
}

/**
 * Takes `amount` off the batches in the order given. `factor` says how many of a batch's units make
 * one of the amount's units; a batch where it is null doesn't convert and is skipped. Running out of
 * stock just stops.
 */
function takeInOrder(
  batches: StockedBatch[],
  amount: number,
  factor: (batch: StockedBatch) => number | null,
): BatchChange[] {
  const changes: BatchChange[] = []
  // Still to take off, in the amount's unit. Kept unrounded so converting back and forth between
  // units can't leave rounding dust.
  let remaining = amount
  for (const batch of batches) {
    const f = factor(batch)
    if (f === null) continue
    const wanted = remaining * f
    if (roundTo3Decimals(wanted) <= 0) break
    const left = subtractQuantity(batch.quantity, wanted)
    changes.push({ batch, left })
    if (left > 0) break
    remaining -= batch.quantity / f
  }
  return changes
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

  return takeInOrder([chosen, ...others], amount, (batch) =>
    batch === chosen ? 1 : unitFactor(chosen.unit, batch.unit, units, chosen.product.pack),
  )
}

/**
 * How much "Used some" on this batch can take, in the batch's unit: the batch plus the product's
 * other batches that convert to it. `skipped` says whether any batch was left out for not
 * converting. Unrounded, like the amounts planConsumption works with.
 */
export function availableToUse(
  chosen: StockedBatch,
  batches: StockedBatch[],
  units: Unit[],
): { amount: number; skipped: boolean } {
  let amount = chosen.quantity
  let skipped = false
  for (const batch of batches) {
    if (batch.productId !== chosen.productId || batch.id === chosen.id) continue
    const factor = unitFactor(chosen.unit, batch.unit, units, chosen.product.pack)
    if (factor === null) skipped = true
    else amount += batch.quantity / factor
  }
  return { amount, skipped }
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
  return takeInOrder(ordered, amount, (batch) =>
    unitFactor(unit, batch.unit, units, batch.product.pack),
  )
}
