import type { Cook, CookInput, Ingredient, Recipe, RecipeInput, ShoppingItemInput } from './types'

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
  /** Deletes a recipe and its cook log. */
  removeRecipe(id: string): Promise<void>
  /** Every logged cook, newest first. */
  listCooks(): Promise<Cook[]>
  logCook(input: CookInput): Promise<Cook>
  removeCook(id: string): Promise<void>
  addToShoppingList(items: ShoppingItemInput[]): Promise<void>
  /** Calls back when another device changes data. Returns an unsubscribe function. */
  subscribe?(onChange: () => void): () => void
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
    if (item.amount !== null && !(item.amount > 0)) {
      throw new Error(`Enter an amount above 0 for ${name}`)
    }
    if (item.unit !== null && item.amount === null) {
      throw new Error(`Enter an amount for ${name}, or clear its unit`)
    }
    return [{ name, amount: item.amount, unit: item.unit, note: item.note?.trim() || null }]
  })
  const steps = input.steps.map((step) => step.trim()).filter(Boolean)
  return { title, steps, ingredients }
}

/** Checks a cook the way the database does, and trims its notes. */
export function cleanCook(input: CookInput): CookInput {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.cookedOn)) throw new Error('Pick the date you cooked it')
  const { rating } = input
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    throw new Error('Pick a rating from 1 to 5')
  }
  const notes = input.notes?.trim() || null
  if (notes && notes.length > 2000) throw new Error('Keep the notes to 2000 characters')
  return { ...input, notes }
}

/** Checks a shopping list item the way the database does, and trims its name. */
export function cleanShoppingItem(item: ShoppingItemInput): ShoppingItemInput {
  const name = item.name.trim()
  if (!name) throw new Error('Enter what to buy')
  if (item.amount !== null && !(item.amount > 0))
    throw new Error(`Enter an amount above 0 for ${name}`)
  if (item.unit !== null && item.amount === null) {
    throw new Error(`Enter an amount for ${name}, or clear its unit`)
  }
  return { ...item, name }
}

/** Newest cook first; same-day cooks by when they were logged. */
export const compareCooks = (a: Cook, b: Cook) =>
  b.cookedOn.localeCompare(a.cookedOn) || b.createdAt.localeCompare(a.createdAt)

export class LocalRecipeStore implements RecipeStore {
  private readonly storage: Storage
  private readonly prefix: string

  constructor(storage: Storage = window.localStorage, prefix = 'pantry') {
    this.storage = storage
    this.prefix = prefix
  }

  private read<T>(name: string): T[] {
    try {
      const raw = this.storage.getItem(`${this.prefix}.${name}`)
      return raw ? (JSON.parse(raw) as T[]) : []
    } catch {
      return []
    }
  }

  private write<T>(name: string, rows: T[]) {
    this.storage.setItem(`${this.prefix}.${name}`, JSON.stringify(rows))
  }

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
        sourceUrl: null,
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
  }

  async listCooks() {
    return this.read<Cook>('cooks').sort(compareCooks)
  }

  async logCook(input: CookInput) {
    const clean = cleanCook(input)
    if (!this.read<Recipe>('recipes').some((r) => r.id === clean.recipeId)) {
      throw new Error('Recipe not found')
    }
    const cook: Cook = {
      ...clean,
      id: crypto.randomUUID(),
      cookedBy: null,
      createdAt: new Date().toISOString(),
    }
    this.write('cooks', [...this.read<Cook>('cooks'), cook])
    return cook
  }

  async removeCook(id: string) {
    this.write(
      'cooks',
      this.read<Cook>('cooks').filter((c) => c.id !== id),
    )
  }

  async addToShoppingList(items: ShoppingItemInput[]) {
    const clean = items.map(cleanShoppingItem)
    const recipes = new Set(this.read<Recipe>('recipes').map((r) => r.id))
    if (clean.some((item) => item.recipeId !== null && !recipes.has(item.recipeId))) {
      throw new Error('Recipe not found')
    }
    // Kept for the shopping list screen (#13).
    const added = clean.map((item) => ({
      ...item,
      id: crypto.randomUUID(),
      checkedAt: null,
      createdAt: new Date().toISOString(),
    }))
    this.write('shoppingList', [...this.read('shoppingList'), ...added])
  }
}
