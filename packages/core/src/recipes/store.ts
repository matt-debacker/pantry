import { LocalStore } from '../lib/localStore'
import { planProductUse } from '../inventory/consume'
import { BUILT_IN_UNITS } from '../inventory/reference'
import type { Batch, Product, StockedBatch } from '../inventory/types'
import { sameTarget, type Feedback, type FeedbackInput } from './feedback'
import { ingredientKey } from './matching'
import { cleanTags, MAX_RECIPE_TAGS, MAX_TAG_LENGTH } from './tags'
import type {
  Cook,
  CookInput,
  CookUse,
  Ingredient,
  IngredientMatch,
  Recipe,
  RecipeInput,
  ShoppingItem,
  ShoppingItemChange,
  ShoppingItemEdit,
  ShoppingItemInput,
} from './types'

/**
 * Where recipes, the cook log and the shopping list are kept. Like the
 * inventory, the app uses Supabase when it is configured and the browser's
 * local storage otherwise.
 */
export interface RecipeStore {
  /** The household's recipes, by title. */
  listRecipes(): Promise<Recipe[]>
  /** Creates a recipe (id null) or replaces one's title, steps and ingredients. */
  saveRecipe(id: string | null, input: RecipeInput): Promise<Recipe>
  /** The photo stored at a recipe's photoPath. Left out where photos aren't kept. */
  loadPhoto?(path: string): Promise<Blob>
  /** Deletes a recipe and its cook log. */
  removeRecipe(id: string): Promise<void>
  /** Every logged cook, newest first. */
  listCooks(): Promise<Cook[]>
  removeCook(id: string): Promise<void>
  /** Feedback on suggestions, newest first. */
  listFeedback(): Promise<Feedback[]>
  /** Saves feedback. A more or less like this replaces the one before it on the same target. */
  addFeedback(input: FeedbackInput): Promise<void>
  removeFeedback(ids: string[]): Promise<void>
  /** Remembered ingredient-to-product matches. */
  listMatches(): Promise<IngredientMatch[]>
  /**
   * Cooks a recipe in one go: logs the cook, remembers each use's match, and
   * takes each amount off the product's batches, soonest-expiring first
   * (unconvertible batches skipped, running out stops quietly). Returns the new
   * cook's id. All or nothing.
   */
  cookRecipe(input: CookInput, uses: CookUse[]): Promise<string>
  /** Names of things the household always has, such as salt, by name. */
  listStaples(): Promise<string[]>
  /** Adds a name to them; one already there, in any case, is left as it is. */
  addStaple(name: string): Promise<void>
  removeStaple(name: string): Promise<void>
  /** The shopping list, oldest first. */
  listShoppingList(): Promise<ShoppingItem[]>
  addToShoppingList(items: ShoppingItemInput[]): Promise<void>
  /**
   * Changes items' names, amounts and units, all or nothing; each stays for the same recipe.
   * Items already gone are skipped.
   */
  editShoppingItems(changes: ShoppingItemChange[]): Promise<void>
  /** Marks lines bought (checked true) or back to buy. */
  checkShoppingItems(ids: string[], checked: boolean): Promise<void>
  removeShoppingItems(ids: string[]): Promise<void>
  /** Puts removed lines back as they were, bought or not, for Undo. */
  restoreShoppingItems(items: ShoppingItem[]): Promise<void>
  /**
   * Calls back when another device changes anything but the shopping list. Returns an
   * unsubscribe function.
   */
  subscribe?(onChange: () => void): () => void
  /** The same, for the shopping list, so a change to it reloads nothing else. */
  subscribeShoppingList?(onChange: () => void): () => void
}

/** The longest name a section of a recipe can have. */
export const MAX_SECTION_LENGTH = 100

/** Checks an amount and unit pair the way the database does. */
function checkAmount(name: string, amount: number | null, unit: string | null) {
  if (amount !== null && !(Number.isFinite(amount) && amount > 0)) {
    throw new Error(`Enter an amount above 0 for ${name}`)
  }
  if (unit !== null && amount === null) {
    throw new Error(`Enter an amount for ${name}, or clear its unit`)
  }
}

/** Whether a YYYY-MM-DD string is a real calendar date. */
function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/**
 * Trims a recipe and checks it the way the database does, so both stores
 * accept and refuse the same input. Blank steps and ingredients are dropped.
 */
export function cleanRecipe(input: RecipeInput): RecipeInput {
  const title = input.title.trim()
  if (!title) throw new Error('Enter a title')
  if (title.length > 200) throw new Error('Keep the title to 200 characters')
  const ingredients = input.ingredients.flatMap((item): Ingredient[] => {
    const name = item.name.trim()
    if (!name) return []
    checkAmount(name, item.amount, item.unit)
    const section = item.section?.trim() || null
    if (section && section.length > MAX_SECTION_LENGTH) {
      throw new Error(`Keep section names to ${MAX_SECTION_LENGTH} characters`)
    }
    return [
      {
        name,
        amount: item.amount,
        unit: item.unit,
        note: item.note?.trim() || null,
        // Left out stays left out: the database then keeps the section the ingredient had.
        ...(item.section !== undefined && { section }),
      },
    ]
  })
  const steps = input.steps.map((step) => step.trim()).filter(Boolean)
  if (input.tags === undefined) return { title, steps, ingredients }
  const tags = cleanTags(input.tags)
  if (tags.length > MAX_RECIPE_TAGS) throw new Error(`Keep to ${MAX_RECIPE_TAGS} tags`)
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    throw new Error(`Keep tags to ${MAX_TAG_LENGTH} characters`)
  }
  return { title, steps, ingredients, tags }
}

/** An imported recipe's link when it is an http(s) address, otherwise null. */
export function cleanSourceUrl(url: string | null | undefined): string | null {
  try {
    const parsed = new URL(url ?? '')
    if (parsed.href.length > 2000) return null
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    // A saved link shouldn't carry a password someone pasted into it.
    parsed.username = ''
    parsed.password = ''
    return parsed.href
  } catch {
    return null
  }
}

/** Checks a cook the way the database does, and trims its notes. */
export function cleanCook(input: CookInput): CookInput {
  if (!isISODate(input.cookedOn)) throw new Error('Pick the date you cooked it')
  const { rating } = input
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    throw new Error('Pick a rating from 1 to 5')
  }
  const notes = input.notes?.trim() || null
  if (notes && notes.length > 2000) throw new Error('Keep the notes to 2000 characters')
  return { ...input, notes }
}

/**
 * Checks and normalizes the uses of cook_recipe the way the database does. A
 * missing amount only remembers the match, so it carries no unit.
 */
export function cleanUses(uses: CookUse[]): CookUse[] {
  return uses.map((use) => {
    const key = ingredientKey(use.ingredientKey)
    if (!key || !use.productId) {
      throw new Error('Each use needs an ingredient and a product')
    }
    checkAmount(key, use.amount, null)
    return {
      ingredientKey: key,
      productId: use.productId,
      amount: use.amount,
      unit: use.amount === null ? null : use.unit,
    }
  })
}

/** Checks a shopping list item the way the database does, and trims its name. */
export function cleanShoppingItem(item: ShoppingItemInput): ShoppingItemInput {
  const name = item.name.trim()
  if (!name) throw new Error('Enter what to buy')
  checkAmount(name, item.amount, item.unit)
  return { ...item, name }
}

/** Checks the name of something the household always has the way the database does, and trims it. */
export function cleanStaple(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (!clean) throw new Error('Enter something you always have')
  if (clean.length > 100) throw new Error('Keep the name to 100 characters')
  return clean
}

/** Checks an edit to a shopping list line the way the database does, and trims its name. */
export function cleanShoppingEdit(edit: ShoppingItemEdit): ShoppingItemEdit {
  const { name, amount, unit } = cleanShoppingItem({ ...edit, recipeId: null })
  return { name, amount, unit }
}

/** Newest cook first; same-day cooks by when they were logged. */
export const compareCooks = (a: Cook, b: Cook) =>
  b.cookedOn.localeCompare(a.cookedOn) || b.createdAt.localeCompare(a.createdAt)

export class LocalRecipeStore extends LocalStore implements RecipeStore {
  async listRecipes() {
    return this.read<Recipe>('recipes').sort((a, b) => a.title.localeCompare(b.title))
  }

  async saveRecipe(id: string | null, input: RecipeInput) {
    const clean = cleanRecipe(input)
    const recipes = this.read<Recipe>('recipes')
    const now = new Date().toISOString()
    if (id === null) {
      const recipe: Recipe = {
        ...clean,
        id: crypto.randomUUID(),
        sourceUrl: cleanSourceUrl(input.sourceUrl),
        source: input.source ?? null,
        createdAt: now,
        updatedAt: now,
      }
      this.write('recipes', [...recipes, recipe])
      return recipe
    }
    const index = recipes.findIndex((r) => r.id === id)
    if (index === -1) throw new Error('Recipe not found')
    recipes[index] = { ...recipes[index], ...clean, updatedAt: now }
    this.write('recipes', recipes)
    return recipes[index]
  }

  async removeRecipe(id: string) {
    this.write(
      'recipes',
      this.read<Recipe>('recipes').filter((r) => r.id !== id),
    )
    this.write(
      'cooks',
      this.read<Cook>('cooks').filter((c) => c.recipeId !== id),
    )
    this.write(
      'suggestionFeedback',
      this.read<Feedback>('suggestionFeedback').filter((f) => f.recipeId !== id),
    )
    // Like the database, list items stay as one-offs.
    this.write(
      'shoppingList',
      this.read<ShoppingItem>('shoppingList').map((item) =>
        item.recipeId === id ? { ...item, recipeId: null } : item,
      ),
    )
  }

  async listCooks() {
    return this.read<Cook>('cooks').sort(compareCooks)
  }

  async removeCook(id: string) {
    this.write(
      'cooks',
      this.read<Cook>('cooks').filter((c) => c.id !== id),
    )
  }

  async listFeedback() {
    return this.read<Feedback>('suggestionFeedback').sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    )
  }

  async addFeedback(input: FeedbackInput) {
    const { recipeId, title, kind, reason } = input
    const kept = this.read<Feedback>('suggestionFeedback').filter(
      (f) => kind === 'not_tonight' || f.kind === 'not_tonight' || !sameTarget(f, input),
    )
    const added = { id: crypto.randomUUID(), recipeId, title, kind, reason }
    this.write('suggestionFeedback', [...kept, { ...added, createdAt: new Date().toISOString() }])
  }

  async removeFeedback(ids: string[]) {
    this.write(
      'suggestionFeedback',
      this.read<Feedback>('suggestionFeedback').filter((f) => !ids.includes(f.id)),
    )
  }

  async listMatches() {
    return this.read<IngredientMatch>('ingredientMatches')
  }

  async cookRecipe(input: CookInput, uses: CookUse[]) {
    const clean = cleanCook(input)
    const cleanedUses = cleanUses(uses)
    if (!this.read<Recipe>('recipes').some((r) => r.id === clean.recipeId)) {
      throw new Error('Recipe not found')
    }
    // Plans everything before writing anything, so a failure leaves no half-cook.
    // Stock is the inventory store's data (same storage and prefix).
    const products = this.read<Product>('products')
    const batches = this.read<Batch>('batches')
    const stocked = new Map<string, number>(batches.map((b) => [b.id, b.quantity]))
    for (const use of cleanedUses) {
      const product = products.find((p) => p.id === use.productId)
      if (!product) throw new Error('Product is not available to this household')
      if (use.amount === null || use.amount <= 0) continue
      const unit = use.unit ?? 'count'
      if (!BUILT_IN_UNITS.some((u) => u.code === unit)) throw new Error(`Unknown unit ${unit}`)
      const mine: StockedBatch[] = batches
        .filter((b) => b.productId === product.id && (stocked.get(b.id) ?? 0) > 0)
        .map((b) => ({ ...b, quantity: stocked.get(b.id) ?? 0, product }))
      for (const change of planProductUse(mine, use.amount, unit, BUILT_IN_UNITS)) {
        stocked.set(change.batch.id, change.left)
      }
    }

    const now = new Date().toISOString()
    const cook: Cook = { ...clean, id: crypto.randomUUID(), cookedBy: null, createdAt: now }
    const matches = new Map(
      this.read<IngredientMatch>('ingredientMatches').map((m) => [m.ingredientKey, m]),
    )
    for (const use of cleanedUses) {
      matches.set(use.ingredientKey, {
        ingredientKey: use.ingredientKey,
        productId: use.productId,
        updatedAt: now,
      })
    }
    this.write(
      'batches',
      batches.flatMap((b) => {
        const quantity = stocked.get(b.id) ?? b.quantity
        return quantity > 0 ? [{ ...b, quantity }] : []
      }),
    )
    this.write('ingredientMatches', [...matches.values()])
    this.write('cooks', [...this.read<Cook>('cooks'), cook])
    return cook.id
  }

  async listStaples() {
    return this.read<string>('staples').sort((a, b) => a.localeCompare(b))
  }

  async addStaple(name: string) {
    const clean = cleanStaple(name)
    const staples = this.read<string>('staples')
    if (staples.some((s) => s.toLowerCase() === clean.toLowerCase())) return
    this.write('staples', [...staples, clean])
  }

  async removeStaple(name: string) {
    this.write(
      'staples',
      this.read<string>('staples').filter((s) => s !== name),
    )
  }

  async addToShoppingList(items: ShoppingItemInput[]) {
    const clean = items.map(cleanShoppingItem)
    const recipes = new Set(this.read<Recipe>('recipes').map((r) => r.id))
    if (clean.some((item) => item.recipeId !== null && !recipes.has(item.recipeId))) {
      throw new Error('Recipe not found')
    }
    const added = clean.map((item): ShoppingItem => ({
      ...item,
      id: crypto.randomUUID(),
      checkedAt: null,
      addedBy: null,
      createdAt: new Date().toISOString(),
    }))
    this.write('shoppingList', [...this.read<ShoppingItem>('shoppingList'), ...added])
  }

  async listShoppingList() {
    // Lines saved before addedBy existed read as added by nobody.
    return this.read<ShoppingItem>('shoppingList')
      .map((item) => ({ ...item, addedBy: item.addedBy ?? null }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  async editShoppingItems(changes: ShoppingItemChange[]) {
    // Checked before anything is written, so a bad edit changes nothing.
    const clean = new Map(changes.map(({ id, edit }) => [id, cleanShoppingEdit(edit)]))
    this.changeShoppingItems([...clean.keys()], (item) => ({ ...item, ...clean.get(item.id) }))
  }

  async checkShoppingItems(ids: string[], checked: boolean) {
    const checkedAt = checked ? new Date().toISOString() : null
    this.changeShoppingItems(ids, (item) => ({ ...item, checkedAt }))
  }

  async removeShoppingItems(ids: string[]) {
    const removed = new Set(ids)
    this.write(
      'shoppingList',
      this.read<ShoppingItem>('shoppingList').filter((item) => !removed.has(item.id)),
    )
  }

  async restoreShoppingItems(items: ShoppingItem[]) {
    this.write('shoppingList', [...this.read<ShoppingItem>('shoppingList'), ...items])
  }

  /** Applies `change` to the listed lines. Like the database, lines already gone are skipped. */
  private changeShoppingItems(ids: string[], change: (item: ShoppingItem) => ShoppingItem) {
    const chosen = new Set(ids)
    this.write(
      'shoppingList',
      this.read<ShoppingItem>('shoppingList').map((item) =>
        chosen.has(item.id) ? change(item) : item,
      ),
    )
  }
}
