import { formatAmount } from '../inventory/reference'
import type { Unit } from '../inventory/types'
import { ingredientKey } from '../recipes/matching'
import type { Recipe, ShoppingItem, ShoppingItemInput } from '../recipes/types'

/**
 * One line as the Shopping screen shows it. The same thing needed for two recipes (same
 * name and unit, both with or without an amount, both still to buy or both bought) is one
 * line, so it is picked up once.
 */
export interface ShoppingLine {
  /** Stable while the line exists: its first item's id. */
  key: string
  items: ShoppingItem[]
  name: string
  /** The amounts added up; null when the items have none. */
  amount: number | null
  unit: string | null
  /** Titles of the recipes it is for, in the order they were added; empty for one-offs. */
  recipes: string[]
  bought: boolean
}

/** Which of the same item counts as already listed: same recipe, name and unit. */
const sameItemKey = (item: ShoppingItemInput) =>
  `${item.recipeId ?? ''}|${ingredientKey(item.name)}|${item.unit ?? ''}`

/**
 * The items not already on the list to buy for the same recipe, so adding a recipe's missing
 * ingredients twice doesn't list them twice. Bought items don't count: they may need buying again.
 */
export function notYetListed(items: ShoppingItemInput[], list: ShoppingItem[]) {
  const listed = new Set(list.filter((i) => i.checkedAt === null).map(sameItemKey))
  return items.filter((item) => !listed.has(sameItemKey(item)))
}

/** The line to buy that already holds this item for the same recipe, which notYetListed goes by. */
export function lineListing(item: ShoppingItemInput, lines: ShoppingLine[]) {
  const key = sameItemKey(item)
  return lines.find((line) => !line.bought && line.items.some((i) => sameItemKey(i) === key))
}

/** One-offs still to buy that are exactly these items, such as ones added before their recipe was saved. */
export function matchingOneOffs(items: ShoppingItemInput[], list: ShoppingItem[]): ShoppingItem[] {
  const wanted = new Set(items.map((i) => `${sameItemKey({ ...i, recipeId: null })}|${i.amount}`))
  return list.filter((i) => i.checkedAt === null && wanted.has(`${sameItemKey(i)}|${i.amount}`))
}

/** "Added 2 items to the shopping list.", or that they were all there already. */
export function addedText(count: number): string {
  if (count === 0) return 'Those items are already on the shopping list.'
  return `Added ${count} item${count === 1 ? '' : 's'} to the shopping list.`
}

/** Groups the list into lines, in the order their first item was added. */
export function shoppingLines(items: ShoppingItem[], recipes: Recipe[]): ShoppingLine[] {
  const titles = new Map(recipes.map((r) => [r.id, r.title]))
  const lines = new Map<string, ShoppingLine>()
  for (const item of items) {
    const bought = item.checkedAt !== null
    // An item without an amount stays apart, so "2 eggs" can't hide another "eggs".
    const group = `${ingredientKey(item.name)}|${item.unit ?? ''}|${item.amount === null}|${bought}`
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
