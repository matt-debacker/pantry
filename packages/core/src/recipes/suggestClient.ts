import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import {
  MAX_INGREDIENTS,
  MAX_PANTRY_ITEMS,
  MAX_RECIPES,
  suggestionsSchema,
  type SuggestError,
  type SuggestRequest,
  type Suggestions,
} from '../../../../supabase/functions/_shared/suggestions.ts'
import { compareByExpiry, toISODate } from '../inventory/dates'
import type { StockedBatch } from '../inventory/types'
import { functionErrorCode } from '../lib/functionError'
import { unwrap } from '../lib/supabaseError'
import type { RankedRecipe } from './rank'
import type { Ingredient } from './types'

export type { SuggestRequest, Suggestions }

export type SuggestResult = Suggestions | { error: SuggestError }

/** AI recipe suggestions for one household. */
export interface SuggestClient {
  /** Whether the household has AI suggestions turned on. */
  isOn(): Promise<boolean>
  setOn(on: boolean): Promise<void>
  /** Never rejects: any failure is an error code, so the app can fall back to its own ranking. */
  suggest(request: SuggestRequest): Promise<SuggestResult>
}

/** A little longer than the function gives Claude, so its own answer arrives first. */
const TIMEOUT_MS = 25_000

const KNOWN_ERRORS: SuggestError[] = [
  'signed_out',
  'invalid_request',
  'no_household',
  'ai_off',
  'daily_cap',
]

const ingredientLine = ({ amount, unit, name, note }: Ingredient) =>
  [amount, unit, note ? `${name}, ${note}` : name].filter((part) => part !== null).join(' ')

/**
 * What to ask Claude: the top of the ranking and what's in stock. Nothing else about the household
 * goes along (no names, cook log or ratings). A very large pantry keeps what expires soonest.
 */
export function suggestRequest(
  ranked: RankedRecipe[],
  stocked: StockedBatch[],
  today: Date = new Date(),
): SuggestRequest {
  return {
    today: toISODate(today),
    pantry: stocked
      .filter((batch) => batch.quantity > 0)
      .sort(compareByExpiry)
      .slice(0, MAX_PANTRY_ITEMS)
      .map(({ product, quantity, unit, expiryDate }) => ({
        name: product.name.slice(0, 200),
        quantity,
        unit,
        expiryDate,
      })),
    recipes: ranked.slice(0, MAX_RECIPES).map(({ recipe }) => ({
      id: recipe.id,
      title: recipe.title.slice(0, 200),
      ingredients: recipe.ingredients
        .slice(0, MAX_INGREDIENTS)
        .map((ingredient) => ingredientLine(ingredient).slice(0, 300)),
    })),
  }
}

export function supabaseSuggestClient(client: SupabaseClient, householdId: string): SuggestClient {
  // The last answer, so coming back to the list doesn't ask (and pay) again for the same pantry.
  let last: { key: string; result: Promise<SuggestResult> } | null = null

  async function ask(request: SuggestRequest): Promise<SuggestResult> {
    try {
      const { data, error } = await client.functions.invoke<unknown>('suggest-recipes', {
        body: request,
        timeout: TIMEOUT_MS,
      })
      if (error) {
        const code = await functionErrorCode(error)
        return { error: KNOWN_ERRORS.find((known) => known === code) ?? 'unavailable' }
      }
      const reply = suggestionsSchema.safeParse(data)
      return reply.success ? reply.data : { error: 'unavailable' }
    } catch {
      return { error: 'unavailable' }
    }
  }

  return {
    async isOn() {
      const row = unwrap<{ ai_suggestions: boolean }>(
        await client.from('households').select('ai_suggestions').eq('id', householdId).single(),
      )
      return row.ai_suggestions
    },
    async setOn(on) {
      // single: an update that reached no row, such as after leaving, is an error too.
      unwrap(
        await client
          .from('households')
          .update({ ai_suggestions: on })
          .eq('id', householdId)
          .select('id')
          .single(),
      )
    },
    suggest(request) {
      const key = JSON.stringify(request)
      if (last?.key === key) return last.result
      const asked = { key, result: ask(request) }
      last = asked
      // A failure is worth another try next time.
      void asked.result.then((result) => {
        if ('error' in result && last === asked) last = null
      })
      return asked.result
    },
  }
}
