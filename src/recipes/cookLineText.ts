import { describeExpiry } from '@shelftotable/core/inventory/dates'
import { formatAmount, unitLabel } from '@shelftotable/core/inventory/reference'
import type { Unit } from '@shelftotable/core/inventory/types'
import { ingredientKey, type PlanLine } from '@shelftotable/core/recipes/matching'
import type { Ingredient } from '@shelftotable/core/recipes/types'

/** An amount as this step shows it; plain counts go without a unit ("3", not "3 count"). */
function amountText(amount: number, unit: string, units: Unit[]): string {
  return unit === 'count' ? String(Number(amount.toFixed(3))) : formatAmount(amount, unit, units)
}

/** An ingredient with its amount, such as "3 cloves garlic". */
export function ingredientText({ name, amount, unit }: Ingredient, units: Unit[]): string {
  return amount === null ? name : `${amountText(amount, unit ?? 'count', units)} ${name}`
}

/**
 * "For curd", to tell apart the lines of an ingredient that the recipe lists more than once. Null
 * for the others, and for a line in no section.
 */
export function forSection(line: PlanLine, lines: PlanLine[]): string | null {
  const { section } = line.ingredient
  if (!section || lines.filter((other) => other.key === line.key).length < 2) return null
  if (/^for\s/i.test(section)) return section
  // Mid-sentence, so "Salted Rim" loses its capitals, but "BBQ sauce" keeps them.
  const name = section.replace(/\p{L}+/gu, (word) =>
    word.slice(1) === word.slice(1).toLowerCase() ? word.toLowerCase() : word,
  )
  return `For ${name}`
}

/** What comes off for a line, such as "250 ml" (never more than there is), or null for nothing. */
export function takesOff(line: PlanLine, units: Unit[]): string | null {
  if (line.amount === null || line.unit === null) return null
  return amountText(Math.min(line.amount, line.have ?? line.amount), line.unit, units)
}

/** Why a line's item was only suggested, for one the person has to pick themselves. */
export function pickReason(suggested: PlanLine): string {
  const name = suggested.candidates.find((c) => c.productId === suggested.productId)?.name
  return suggested.expiredOn && name
    ? `${name} ${describeExpiry(suggested.expiredOn).toLowerCase()}. Pick it if you used it, or nothing comes off.`
    : 'Several items fit. Pick the one you used, or nothing comes off.'
}

/** Why nothing comes off for a line yet; `stockUnit` is the unit an amount can be entered in. */
export function missingReason(line: PlanLine, stockUnit: string, units: Unit[]): string {
  if (line.similar)
    return `You have ${line.similar}, which may work. Pick it if you used it, or nothing comes off.`
  if (line.productId === null) return 'Not in stock, so nothing comes off.'
  if (line.flag === 'missing') return 'None is left to take off.'
  const enter = 'Enter how much you used, or nothing comes off.'
  if (line.flag !== 'unconvertible') return `The recipe has no amount. ${enter}`
  const used = units.find((u) => u.code === line.ingredient.unit)
  const label =
    used?.dimension === 'each' && used.code !== 'count'
      ? `${used.label[0].toUpperCase()}${used.label.slice(1)} don’t`
      : 'The recipe’s amount doesn’t'
  return `${label} convert to ${unitLabel(stockUnit, units)}. ${enter}`
}

/** What is worth knowing about an amount that comes off, such as stock running short; often nothing. */
export function takesOffNotes(line: PlanLine, entered: boolean, units: Unit[]): string[] {
  const notes: string[] = []
  if (line.amount !== null && line.unit !== null) {
    const wanted = amountText(line.amount, line.unit, units)
    if (line.flag === 'short')
      notes.push(entered ? 'All you have.' : `All you have. The recipe uses ${wanted}.`)
    if (line.flag === 'unsure') notes.push('The rest is in a unit that doesn’t convert.')
  }
  if (line.expiredOn) notes.push(`${describeExpiry(line.expiredOn)}.`)
  return notes
}

/**
 * Which part of the recipe a line is for, and the item it takes from when that is named differently:
 * "For curd, from Unsalted butter". Null when there is nothing to tell.
 */
export function forAndFrom(
  line: PlanLine,
  lines: PlanLine[],
  itemName: string | undefined,
): string | null {
  const section = forSection(line, lines)
  const item = itemName && ingredientKey(itemName) !== line.key ? itemName : null
  if (!item) return section
  return section ? `${section}, from ${item}` : `From ${item}`
}
