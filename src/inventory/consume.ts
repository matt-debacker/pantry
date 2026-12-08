import { compareByExpiry, subtractQuantity } from './dates'
import { convert } from './reference'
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
    .sort(compareByExpiry)

  const from = unitOf(chosen.unit)
  /** Converts an amount between the chosen batch's unit and another batch's, or null. */
  const toUnitOf = (batch: StockedBatch, value: number, back = false) => {
    if (batch === chosen) return value
    const to = unitOf(batch.unit)
    if (!from || !to) return null
    return back ? convert(value, to, from) : convert(value, from, to)
  }

  const changes: BatchChange[] = []
  // Still to take off, in the chosen batch's unit.
  let remaining = amount

  for (const batch of [chosen, ...others]) {
    const wanted = toUnitOf(batch, remaining)
    if (wanted === null) continue
    const left = subtractQuantity(batch.quantity, wanted)
    changes.push({ batch, left })
    if (left > 0) break
    remaining = subtractQuantity(remaining, toUnitOf(batch, batch.quantity, true) ?? 0)
    if (remaining === 0) break
  }

  return changes
}
