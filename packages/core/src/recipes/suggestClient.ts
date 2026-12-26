import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import {
  MAX_AVOID,
  MAX_PANTRY_ITEMS,
  MAX_UNITS,
  suggestionsSchema,
  type Style,
  type SuggestedRecipe,
  type SuggestError,
  type SuggestRequest,
  type Suggestions,
} from '../../../../supabase/functions/_shared/suggestions.ts'
import { compareByExpiry, expiryStatus, toISODate } from '../inventory/dates'
import type { StockedBatch, Unit } from '../inventory/types'
import { functionErrorCode } from '../lib/functionError'
import { unwrap } from '../lib/supabaseError'

export type { Style, SuggestedRecipe, SuggestError, SuggestRequest, Suggestions }

export type SuggestResult = Suggestions | { error: SuggestError }

/** New recipes from Claude for one household. */
export interface SuggestClient {
  /** Whether the household has AI suggestions turned on. */
  isOn(): Promise<boolean>
  setOn(on: boolean): Promise<void>
  /** Asks for new recipes; every call counts towards the daily cap. Never rejects: any failure is an error code. */
  suggest(request: SuggestRequest): Promise<SuggestResult>
}

/** A little longer than the function gives Claude, so its own answer arrives first. */
const TIMEOUT_MS = 50_000

const KNOWN_ERRORS: SuggestError[] = [
  'signed_out',
  'invalid_request',
  'no_household',
  'ai_off',
  'daily_cap',
]

/** What new recipes can use: everything in stock but expired meat and fish, which nobody should be told to cook. */
export const suggestableStock = (stocked: StockedBatch[], today: Date = new Date()) =>
  stocked.filter(
    ({ quantity, product, expiryDate }) =>
      quantity > 0 &&
      !(product.category === 'meat_fish' && expiryStatus(expiryDate, today) === 'expired'),
  )

export interface SuggestOptions {
  styles?: Style[]
  /** Titles already suggested, oldest first. */
  avoid?: string[]
  today?: Date
}

/**
 * What to ask Claude: what's in stock and the styles picked. Nothing else about the household goes
 * along (no names, saved recipes or cook log). A very large pantry keeps what expires soonest.
 * Null when there is nothing to use.
 */
export function suggestRequest(
  stocked: StockedBatch[],
  units: Unit[],
  { styles = [], avoid = [], today = new Date() }: SuggestOptions = {},
): SuggestRequest | null {
  const inStock = suggestableStock(stocked, today)
  if (inStock.length === 0) return null
  return {
    today: toISODate(today),
    pantry: inStock
      .sort(compareByExpiry)
      .slice(0, MAX_PANTRY_ITEMS)
      .map(({ product, quantity, unit, expiryDate }) => ({
        name: product.name.slice(0, 200),
        quantity,
        unit,
        expiryDate,
      })),
    units: units.slice(0, MAX_UNITS).map((unit) => unit.code),
    styles,
    avoid: avoid.slice(-MAX_AVOID),
  }
}

export function supabaseSuggestClient(client: SupabaseClient, householdId: string): SuggestClient {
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
    suggest: ask,
  }
}
