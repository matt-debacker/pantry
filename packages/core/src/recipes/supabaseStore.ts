import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'
import type { Feedback, FeedbackInput } from './feedback'
import { photoBase64 } from './photoClient'
import {
  cleanCook,
  cleanRecipe,
  cleanSourceUrl,
  cleanShoppingEdit,
  cleanShoppingItem,
  cleanStaple,
  cleanUses,
  compareCooks,
  type RecipeStore,
} from './store'
import type {
  Cook,
  CookInput,
  CookUse,
  IngredientMatch,
  Recipe,
  RecipeInput,
  ShoppingItem,
  ShoppingItemChange,
  ShoppingItemInput,
} from './types'

interface IngredientRow {
  position: number
  name: string
  amount: number | string | null
  unit: string | null
  note: string | null
  section: string | null
}

interface RecipeRow {
  id: string
  title: string
  steps: string[]
  source_url: string | null
  photo_path: string | null
  /** Left out until the database has the column. */
  source?: 'ai' | null
  /** Left out until the database has the column. */
  tags?: string[]
  created_at: string
  updated_at: string
  recipe_ingredients: IngredientRow[]
}

interface CookRow {
  id: string
  recipe_id: string
  cooked_on: string
  rating: number | null
  notes: string | null
  cooked_by: string | null
  created_at: string
}

interface FeedbackRow {
  id: string
  recipe_id: string | null
  title: string
  kind: Feedback['kind']
  reason: Feedback['reason']
  created_at: string
}

interface ShoppingRow {
  id: string
  name: string
  amount: number | string | null
  unit: string | null
  recipe_id: string | null
  checked_at: string | null
  added_by: string | null
  created_at: string
}

// `*` rather than a list of names, so the app still reads recipes from a database that doesn't have
// the newest column yet.
const RECIPE_COLUMNS = '*, recipe_ingredients (position, name, amount, unit, note, section)'
const COOK_COLUMNS = 'id, recipe_id, cooked_on, rating, notes, cooked_by, created_at'
const FEEDBACK_COLUMNS = 'id, recipe_id, title, kind, reason, created_at'
const PHOTOS = 'recipe-photos'
const SHOPPING_COLUMNS = 'id, name, amount, unit, recipe_id, checked_at, added_by, created_at'

/** Postgres numeric comes back as a string; the app wants a number. */
const toAmount = (amount: number | string | null) => (amount === null ? null : Number(amount))

const toRecipe = (row: RecipeRow): Recipe => ({
  id: row.id,
  title: row.title,
  steps: row.steps,
  ingredients: [...row.recipe_ingredients]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      name: i.name,
      amount: toAmount(i.amount),
      unit: i.unit,
      note: i.note,
      section: i.section,
    })),
  sourceUrl: row.source_url,
  photoPath: row.photo_path,
  source: row.source,
  tags: row.tags,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const toCook = (row: CookRow): Cook => ({
  id: row.id,
  recipeId: row.recipe_id,
  cookedOn: row.cooked_on,
  rating: row.rating,
  notes: row.notes,
  cookedBy: row.cooked_by,
  createdAt: row.created_at,
})

const toShoppingItem = (row: ShoppingRow): ShoppingItem => ({
  id: row.id,
  name: row.name,
  amount: toAmount(row.amount),
  unit: row.unit,
  recipeId: row.recipe_id,
  checkedAt: row.checked_at,
  addedBy: row.added_by,
  createdAt: row.created_at,
})

/**
 * Reads and writes the recipe tables. Row-level security limits rows to the
 * signed-in user's household, and the database fills in household_id.
 */
export class SupabaseRecipeStore implements RecipeStore {
  private readonly client: SupabaseClient

  constructor(client: SupabaseClient) {
    this.client = client
  }

  async listRecipes() {
    const result = await this.client.from('recipes').select(RECIPE_COLUMNS).order('title')
    return unwrap<RecipeRow[]>(result).map(toRecipe)
  }

  async saveRecipe(id: string | null, input: RecipeInput) {
    const clean = cleanRecipe(input)
    // Before the recipe, so if this fails nothing is saved and trying again can't save it twice.
    const photoPath = id === null && input.photo ? await this.storePhoto(input.photo) : null
    // One call, so the recipe and its ingredients are saved together or not at all.
    const savedId = unwrap<string>(
      await this.client.rpc('save_recipe', {
        recipe_id: id,
        title: clean.title,
        steps: clean.steps,
        ingredients: clean.ingredients,
        // Sent only when they changed, so other saves work on a database without tags.
        ...(clean.tags && { tags: clean.tags }),
      }),
    )
    const sourceUrl = cleanSourceUrl(input.sourceUrl)
    const { source } = input
    if (id === null && (sourceUrl || photoPath || source)) {
      // The recipe is already saved; losing where it came from isn't worth failing the save
      // (and a retry would save it twice).
      const link = () =>
        this.client
          .from('recipes')
          .update({
            ...(sourceUrl && { source_url: sourceUrl }),
            ...(photoPath && { photo_path: photoPath }),
            ...(source && { source }),
          })
          .eq('id', savedId)
      let linked = await link()
      // A photo no recipe points at gets deleted, and a lost AI mark can't be put back, so both
      // are worth a second try.
      if (linked.error && (photoPath || source)) linked = await link()
      if (linked.error) console.warn('Could not save where the recipe came from', linked.error)
    }
    const result = await this.client
      .from('recipes')
      .select(RECIPE_COLUMNS)
      .eq('id', savedId)
      .single()
    return toRecipe(unwrap<RecipeRow>(result))
  }

  /**
   * Keeps a photo in the household's own folder and returns its path. The clean-photos function
   * deletes photos no recipe uses, so nothing here has to.
   */
  private async storePhoto(photo: string): Promise<string> {
    const household = unwrap<string>(await this.client.rpc('current_household_id'))
    const path = `${household}/${crypto.randomUUID()}.jpg`
    const bytes = Uint8Array.from(atob(photoBase64(photo)), (char) => char.charCodeAt(0))
    const { error } = await this.client.storage.from(PHOTOS).upload(path, bytes, {
      contentType: 'image/jpeg',
      // A path is never used for another photo.
      cacheControl: '31536000',
    })
    if (error) {
      throw new Error('Couldn’t save the photo. Check your connection and try again.', {
        cause: error,
      })
    }
    return path
  }

  async loadPhoto(path: string) {
    return unwrap<Blob>(await this.client.storage.from(PHOTOS).download(path))
  }

  async removeRecipe(id: string) {
    unwrap(await this.client.from('recipes').delete().eq('id', id))
  }

  async listCooks() {
    const result = await this.client.from('cook_log').select(COOK_COLUMNS)
    return unwrap<CookRow[]>(result).map(toCook).sort(compareCooks)
  }

  async removeCook(id: string) {
    unwrap(await this.client.from('cook_log').delete().eq('id', id))
  }

  async listFeedback() {
    // "Not tonight" only counts today, so old ones don't crowd marks out of the limit. Two days
    // back covers today in any time zone.
    const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
    const result = await this.client
      .from('suggestion_feedback')
      .select(FEEDBACK_COLUMNS)
      .or(`kind.neq.not_tonight,created_at.gte.${since}`)
      .order('created_at', { ascending: false })
      .limit(500)
    // A database without the table yet still loads the recipes.
    if (result.error?.code === 'PGRST205' || result.error?.code === '42P01') return []
    return unwrap<FeedbackRow[]>(result).map(({ recipe_id, created_at, ...row }): Feedback => ({
      ...row,
      recipeId: recipe_id,
      createdAt: created_at,
    }))
  }

  async addFeedback(input: FeedbackInput) {
    const { recipeId, title, kind, reason, suggestionLogId = null, context = null } = input
    const added = unwrap<{ id: string }>(
      await this.client
        .from('suggestion_feedback')
        .insert({
          recipe_id: recipeId,
          title,
          kind,
          reason,
          suggestion_log_id: suggestionLogId,
          context,
        })
        .select('id')
        .single(),
    )
    if (kind === 'not_tonight') return
    // The one it replaces goes, context and all: an idea since liked is no case of a bad one.
    // The new one first, so a failure here leaves a mark rather than none; the newest one counts.
    const earlier = this.client
      .from('suggestion_feedback')
      .delete()
      .neq('id', added.id)
      .in('kind', ['up', 'down'])
    unwrap(
      await (recipeId
        ? earlier.eq('recipe_id', recipeId)
        : earlier.is('recipe_id', null).eq('title', title)),
    )
  }

  async removeFeedback(ids: string[]) {
    unwrap(await this.client.from('suggestion_feedback').delete().in('id', ids))
  }

  async listMatches() {
    const result = await this.client
      .from('ingredient_matches')
      .select('ingredient_key, product_id, updated_at')
    return unwrap<{ ingredient_key: string; product_id: string; updated_at: string }[]>(result).map(
      (row): IngredientMatch => ({
        ingredientKey: row.ingredient_key,
        productId: row.product_id,
        updatedAt: row.updated_at,
      }),
    )
  }

  async cookRecipe(input: CookInput, uses: CookUse[]) {
    const clean = cleanCook(input)
    // One call: the cook, the matches and the stock change succeed or fail together.
    return unwrap<string>(
      await this.client.rpc('cook_recipe', {
        recipe_id: clean.recipeId,
        cooked_on: clean.cookedOn,
        rating: clean.rating,
        notes: clean.notes,
        uses: cleanUses(uses).map((use) => ({
          ingredient_key: use.ingredientKey,
          product_id: use.productId,
          amount: use.amount,
          unit: use.unit,
        })),
      }),
    )
  }

  async listStaples() {
    const result = await this.client.from('staples').select('name').order('name')
    // Before the migration is applied there is no table. Recipes work without it.
    if (result.error?.code === 'PGRST205' || result.error?.code === '42P01') return []
    return unwrap<{ name: string }[]>(result).map((row) => row.name)
  }

  async addStaple(name: string) {
    unwrap(
      await this.client
        .from('staples')
        .upsert(
          { name: cleanStaple(name) },
          { onConflict: 'household_id,name_key', ignoreDuplicates: true },
        ),
    )
  }

  async removeStaple(name: string) {
    unwrap(await this.client.from('staples').delete().eq('name', name))
  }

  async addToShoppingList(items: ShoppingItemInput[]) {
    if (items.length === 0) return
    const clean = items.map(cleanShoppingItem)
    unwrap(
      await this.client.from('shopping_list_items').insert(
        clean.map((item) => ({
          name: item.name,
          amount: item.amount,
          unit: item.unit,
          recipe_id: item.recipeId,
        })),
      ),
    )
  }

  async listShoppingList() {
    const result = await this.client
      .from('shopping_list_items')
      .select(SHOPPING_COLUMNS)
      .order('created_at')
    return unwrap<ShoppingRow[]>(result).map(toShoppingItem)
  }

  async editShoppingItems(changes: ShoppingItemChange[]) {
    if (changes.length === 0) return
    const edits = changes.map(({ id, edit }) => ({ id, ...cleanShoppingEdit(edit) }))
    // One call, so a merged line's rows change together or not at all.
    unwrap(await this.client.rpc('edit_shopping_items', { edits }))
  }

  async checkShoppingItems(ids: string[], checked: boolean) {
    if (ids.length === 0) return
    const checkedAt = checked ? new Date().toISOString() : null
    unwrap(
      await this.client.from('shopping_list_items').update({ checked_at: checkedAt }).in('id', ids),
    )
  }

  async removeShoppingItems(ids: string[]) {
    if (ids.length === 0) return
    unwrap(await this.client.from('shopping_list_items').delete().in('id', ids))
  }

  async restoreShoppingItems(items: ShoppingItem[]) {
    if (items.length === 0) return
    unwrap(
      await this.client.from('shopping_list_items').insert(
        // The database stamps added_by with whoever undid.
        items.map((item) => ({
          id: item.id,
          name: item.name,
          amount: item.amount,
          unit: item.unit,
          recipe_id: item.recipeId,
          checked_at: item.checkedAt,
          created_at: item.createdAt,
        })),
      ),
    )
  }

  subscribe(onChange: () => void) {
    const tables = ['recipes', 'recipe_ingredients', 'cook_log', 'ingredient_matches', 'staples']
    const stop = this.listen('recipe-changes', tables, onChange)
    // Its own channel, so a database without the table yet doesn't stop the others.
    const stopFeedback = this.listen('feedback-changes', ['suggestion_feedback'], onChange)
    return () => {
      stop()
      stopFeedback()
    }
  }

  subscribeShoppingList(onChange: () => void) {
    return this.listen('shopping-changes', ['shopping_list_items'], onChange)
  }

  private listen(name: string, tables: string[], onChange: () => void) {
    // A unique name, so a second subscription (StrictMode, two screens) gets its own channel.
    const channel = this.client.channel(`${name}-${crypto.randomUUID()}`)
    for (const table of tables) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange)
    }
    channel.subscribe()
    return () => {
      void this.client.removeChannel(channel)
    }
  }
}
