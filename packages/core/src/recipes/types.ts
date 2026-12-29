/** One line of a recipe's ingredient list, such as "2 cups flour, sifted". */
export interface Ingredient {
  name: string
  /** Null for ingredients without an amount, such as "salt to taste". */
  amount: number | null
  /** A unit code from the units table; null for a plain count ("2 eggs") or no amount. */
  unit: string | null
  note: string | null
  /** The part of the recipe it is for, such as "Curd"; null or left out for none. */
  section?: string | null
}

export interface Recipe {
  id: string
  title: string
  /** In order, one step per entry. */
  steps: string[]
  /** In the order they are listed. */
  ingredients: Ingredient[]
  /** Where an imported recipe came from (#14). */
  sourceUrl: string | null
  /** Where the photo it was imported from is stored (#15). Never set in the browser-only store. */
  photoPath?: string | null
  /** 'ai' when Claude wrote it (#243). Nothing for every other recipe, and for older ones. */
  source?: 'ai' | null
  /** Such as "Vegan" or "Thai" (#305), as typed. Nothing for a recipe read without them. */
  tags?: string[]
  createdAt: string
  updatedAt: string
}

export type RecipeInput = Pick<Recipe, 'title' | 'steps' | 'ingredients'> & {
  /** Left out keeps the tags the recipe has. */
  tags?: string[]
  /** Where an imported recipe came from; only read when the recipe is first saved. */
  sourceUrl?: string | null
  /** The photo it was imported from, as a JPEG data URL; only read when the recipe is first saved. */
  photo?: string
  /** Set when Claude wrote the recipe; only read when it is first saved. */
  source?: 'ai'
}

/** One time the household cooked a recipe. */
export interface Cook {
  id: string
  recipeId: string
  /** Local calendar date as YYYY-MM-DD. */
  cookedOn: string
  /** 1 to 5, or null when not rated. Shown as a tier: see tiers.ts. */
  rating: number | null
  notes: string | null
  /** The member who logged it; null in the browser-only store or once they leave. */
  cookedBy: string | null
  createdAt: string
}

export type CookInput = Pick<Cook, 'recipeId' | 'cookedOn' | 'rating' | 'notes'>

/** Something to buy, for a recipe or (recipeId null) a one-off. */
export interface ShoppingItemInput {
  name: string
  amount: number | null
  unit: string | null
  recipeId: string | null
}

/** The parts of a shopping list line that can be changed after it is added. */
export type ShoppingItemEdit = Pick<ShoppingItemInput, 'name' | 'amount' | 'unit'>

/** An edit to one row of the shopping list. */
export interface ShoppingItemChange {
  id: string
  edit: ShoppingItemEdit
}

/** A line on the household's shopping list. */
export interface ShoppingItem extends ShoppingItemInput {
  id: string
  /** When it was bought; null while it is still to buy. */
  checkedAt: string | null
  /** The member who added it; null in the browser-only store or once they leave. */
  addedBy: string | null
  createdAt: string
}

/** A remembered choice: this ingredient name is this inventory product. */
export interface IngredientMatch {
  /** The ingredient's name, normalized by ingredientKey. */
  ingredientKey: string
  productId: string
  updatedAt: string
}

/** One ingredient taken out of stock when a recipe is cooked. */
export interface CookUse {
  ingredientKey: string
  productId: string
  /** Null only remembers the match. */
  amount: number | null
  /** A unit code; null means a plain count. */
  unit: string | null
}
