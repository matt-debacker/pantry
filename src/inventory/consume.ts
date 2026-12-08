import { compareByExpiry, subtractQuantity } from './dates'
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
 * convert. Batches in a unit that can't convert (cans vs g) are skipped. If the
 * amount is more than everything in stock, every batch it can reach is emptied.
 */
export function planConsumption(
  chosen: StockedBatch,
  amount: number,
  batches: StockedBatch[],
  units: Unit[],
): BatchChange[] {
  const unitOf = (code: string) => units.find((u) => u.code === code)
  const others = batches
    .filter((b) => b.productId === chosen.productId && b.id !== chosen.id)
    // Same order as the use_some database function: expiry, then oldest first.
    .sort((a, b) => compareByExpiry(a, b) || a.createdAt.localeCompare(b.createdAt))

  const from = unitOf(chosen.unit)
  /** How many of a batch's units make one of the chosen batch's units, or null if they don't convert. */
  const factor = (batch: StockedBatch) => {
    if (batch === chosen || batch.unit === chosen.unit) return 1
    const to = unitOf(batch.unit)
    if (!from || !to || from.dimension !== to.dimension) return null
    if (from.toBase === null || to.toBase === null) return null
    return from.toBase / to.toBase
  }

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
