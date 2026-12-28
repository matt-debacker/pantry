import type { SupabaseClient } from '@supabase/supabase-js'
import type { Unit } from '../inventory/types'
import { functionErrorCode } from '../lib/functionError'
import { parseIngredientLines } from './parseIngredient'
import { MAX_SECTION_LENGTH } from './store'
import type { RecipeInput } from './types'

/**
 * Why a link couldn't be imported. The first five come from the import-recipe
 * Edge Function; "failed" covers anything else, such as being offline.
 */
export type ImportFailure =
  'invalid_url' | 'signed_out' | 'unreachable' | 'blocked' | 'no_recipe' | 'failed'

export type ImportResult =
  { recipe: RecipeInput & { sourceUrl: string } } | { error: ImportFailure }

const KNOWN_FAILURES: ImportFailure[] = [
  'invalid_url',
  'signed_out',
  'unreachable',
  'blocked',
  'no_recipe',
]

interface FunctionRecipe {
  title: string
  ingredients: string[]
  /** The section of each ingredient, in the same order. A function from before sections has none. */
  sections?: unknown
  steps: string[]
  sourceUrl: string
}

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** Whether the function's answer has the shape this app relies on. */
function isWellFormed(recipe: Partial<FunctionRecipe> | undefined): recipe is FunctionRecipe {
  return (
    typeof recipe?.title === 'string' &&
    typeof recipe.sourceUrl === 'string' &&
    isTextList(recipe.ingredients) &&
    isTextList(recipe.steps)
  )
}

const sectionAt = (sections: unknown, i: number): string | null => {
  const section: unknown = Array.isArray(sections) ? sections[i] : null
  return typeof section === 'string' ? section.trim().slice(0, MAX_SECTION_LENGTH) || null : null
}

/** The failure code in an Edge Function error response, or "failed". */
async function failureFrom(error: unknown): Promise<ImportFailure> {
  const code = await functionErrorCode(error)
  return KNOWN_FAILURES.find((known) => known === code) ?? 'failed'
}

/**
 * Asks the import-recipe Edge Function for the recipe at a link, and turns
 * its ingredient lines into amounts, units and names for the recipe form.
 */
export async function importRecipeFromLink(
  client: SupabaseClient,
  url: string,
  units: Unit[],
): Promise<ImportResult> {
  // invoke reports failures in `error` rather than throwing.
  const { data, error } = await client.functions.invoke<{ recipe?: FunctionRecipe }>(
    'import-recipe',
    { body: { url } },
  )
  if (error) return { error: await failureFrom(error) }
  const recipe = data?.recipe
  if (!isWellFormed(recipe)) return { error: 'failed' }
  return {
    recipe: {
      title: recipe.title,
      steps: recipe.steps,
      ingredients: recipe.ingredients.flatMap((line, i) => {
        if (!line.trim()) return []
        const section = sectionAt(recipe.sections, i)
        return parseIngredientLines(line, units).map((ingredient) => ({
          ...ingredient,
          ...(section && { section }),
        }))
      }),
      sourceUrl: recipe.sourceUrl,
    },
  }
}

/** A link reduced to what identifies the page: no #fragment, trailing slash or "www.". */
export function sameLinkKey(link: string): string {
  try {
    const url = new URL(link.trim())
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    return `${host}${url.pathname.replace(/\/+$/, '')}${url.search}`
  } catch {
    return link.trim()
  }
}
