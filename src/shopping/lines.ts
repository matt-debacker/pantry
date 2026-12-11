import { formatAmount } from '../inventory/reference'
import type { Unit } from '../inventory/types'
import { ingredientKey } from '../recipes/matching'
import type { Recipe, ShoppingItem } from '../recipes/types'

/**
 * One line as the Shopping screen shows it. The same thing needed for two recipes (same
 * name and unit, both still to buy or both bought) is one line, so it is picked up once.
 */
export interface ShoppingLine {
  /** Stable while the line exists: its first item's id. */
  key: string
  items: ShoppingItem[]
  name: string
  /** The amounts added up; null when no item has one. */
  amount: number | null
  unit: string | null
  /** Titles of the recipes it is for, in the order they were added; empty for one-offs. */
  recipes: string[]
  bought: boolean
}

/** Groups the list into lines, in the order their first item was added. */
export function shoppingLines(items: ShoppingItem[], recipes: Recipe[]): ShoppingLine[] {
  const titles = new Map(recipes.map((r) => [r.id, r.title]))
  const lines = new Map<string, ShoppingLine>()
  for (const item of items) {
    const bought = item.checkedAt !== null
    const group = `${ingredientKey(item.name)}|${item.unit ?? ''}|${bought}`
    const line = lines.get(group) ?? {
      key: item.id,
      items: [],
      name: item.name,
      amount: null,
      unit: item.unit,
      recipes: [],
      bought,
    }
    line.items.push(item)
    if (item.amount !== null) line.amount = (line.amount ?? 0) + item.amount
    const title = item.recipeId && titles.get(item.recipeId)
    if (title && !line.recipes.includes(title)) line.recipes.push(title)
    lines.set(group, line)
  }
  return [...lines.values()]
}

/** "2 cups flour", "3 eggs" or just "bread". */
export function lineText(line: Pick<ShoppingLine, 'name' | 'amount' | 'unit'>, units: Unit[]) {
  if (line.amount === null) return line.name
  const amount = line.unit
    ? formatAmount(line.amount, line.unit, units)
    : String(Number(line.amount.toFixed(3)))
  return `${amount} ${line.name}`
}
