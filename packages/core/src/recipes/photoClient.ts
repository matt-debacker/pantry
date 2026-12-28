import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import {
  photoReplySchema,
  type PhotoRequest,
} from '../../../../supabase/functions/_shared/photoImport.ts'
import type { Unit } from '../inventory/types'
import { tidyIngredient } from './ideas'
import { splitCombined } from './parseIngredient'
import { MAX_SECTION_LENGTH } from './store'
import { AI_TIMEOUT_MS, aiErrorFrom, type SuggestError } from './suggestClient'
import type { RecipeInput } from './types'

/** Why a photo couldn't be imported. "no_recipe" means Claude looked and found none. */
export type PhotoFailure = SuggestError | 'no_recipe'

export type PhotoImportResult =
  { recipe: RecipeInput & { photo: string } } | { error: PhotoFailure }

/** What every photo starts with: a JPEG as a data URL. */
const JPEG_PREFIX = 'data:image/jpeg;base64,'

/** A photo's bytes as base64, without the data URL's prefix. */
export const photoBase64 = (photo: string) => photo.slice(JPEG_PREFIX.length)

/**
 * Has Claude read the recipe in a photo (a JPEG data URL), for the recipe form. Each call counts
 * towards the household's daily cap. Never rejects: any failure is an error code.
 */
export async function importRecipeFromPhoto(
  client: SupabaseClient,
  photo: string,
  units: Unit[],
): Promise<PhotoImportResult> {
  const body: PhotoRequest = { photo: photoBase64(photo), units: units.map((unit) => unit.code) }
  try {
    const { data, error } = await client.functions.invoke<unknown>('import-recipe-photo', {
      body,
      timeout: AI_TIMEOUT_MS,
    })
    if (error) return { error: await aiErrorFrom(error) }
    const reply = photoReplySchema.safeParse(data)
    if (!reply.success) return { error: 'unavailable' }
    const { recipe } = reply.data
    if (!recipe) return { error: 'no_recipe' }
    return {
      recipe: {
        title: recipe.title,
        // The form has one step per line, so a line break inside a step would split it.
        steps: recipe.steps.map((step) => step.replace(/\s+/g, ' ').trim()),
        ingredients: splitCombined(
          recipe.ingredients.map((ingredient) => ({
            ...tidyIngredient(ingredient, units),
            section: ingredient.section?.trim().slice(0, MAX_SECTION_LENGTH) || null,
          })),
          units,
        ),
        photo,
      },
    }
  } catch {
    return { error: 'unavailable' }
  }
}
