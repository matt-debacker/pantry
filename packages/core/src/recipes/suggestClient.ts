import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import {
  MAX_AVOID,
  MAX_PANTRY_ITEMS,
  MAX_STYLE_LENGTH,
  MAX_STYLES,
  MAX_UNITS,
  suggestReplySchema,
  type DislikedIdea,
  type FeedbackReason,
  type SuggestReply,
  type SuggestedRecipe,
  type SuggestError,
  type SuggestRequest,
  type Suggestions,
} from '../../../../supabase/functions/_shared/suggestions.ts'
import { compareByExpiry, toISODate } from '../inventory/dates'
import type { StockedBatch, Unit } from '../inventory/types'
import { functionErrorCode } from '../lib/functionError'
import { unwrap } from '../lib/supabaseError'
import { cookableStock } from './stock'

export { MAX_STYLE_LENGTH }
export type {
  DislikedIdea,
  FeedbackReason,
  SuggestedRecipe,
  SuggestError,
  SuggestRequest,
  Suggestions,
}

export type SuggestResult = SuggestReply | { error: SuggestError }

/** New recipes from Claude for one household. */
export interface SuggestClient {
  /** Whether the household has AI suggestions turned on. */
  isOn(): Promise<boolean>
  setOn(on: boolean): Promise<void>
  /** Asks for new recipes; every call counts towards the daily cap. Never rejects: any failure is an error code. */
  suggest(request: SuggestRequest): Promise<SuggestResult>
}

/** A little longer than the function gives Claude, so its own answer arrives first. */
export const AI_TIMEOUT_MS = 50_000

const KNOWN_ERRORS: SuggestError[] = [
  'signed_out',
  'invalid_request',
  'no_household',
  'ai_off',
  'daily_cap',
]

/** Why a function that asks Claude failed: its own error code, or "unavailable" for anything else. */
export async function aiErrorFrom(error: unknown): Promise<SuggestError> {
  const code = await functionErrorCode(error)
  return KNOWN_ERRORS.find((known) => known === code) ?? 'unavailable'
}

export interface SuggestOptions {
  /** The person's own tags. */
  styles?: string[]
  /** Titles already suggested, oldest first. */
  avoid?: string[]
  today?: Date
  /** Titles of Claude's earlier ideas the household wanted more, or less, of. */
  liked?: string[]
  disliked?: DislikedIdea[]
}

/**
 * What to ask Claude: what's in stock, the styles picked, and which of its own earlier ideas were
 * wanted more or less of. Nothing else about the household goes along (no names, saved recipes,
 * cook log or feedback on saved recipes). A very large pantry keeps what expires soonest.
 * Null when there is nothing to use.
 */
export function suggestRequest(
  stocked: StockedBatch[],
  units: Unit[],
  { styles = [], avoid = [], today = new Date(), liked = [], disliked = [] }: SuggestOptions = {},
): SuggestRequest | null {
  const inStock = cookableStock(stocked, today)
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
    styles: styles.slice(0, MAX_STYLES),
    avoid: avoid.slice(-MAX_AVOID),
    // Left out when empty, so a function deployed before these fields still accepts the request.
    ...(liked.length > 0 && { liked }),
    ...(disliked.length > 0 && { disliked }),
  }
}

export function supabaseSuggestClient(client: SupabaseClient, householdId: string): SuggestClient {
  async function ask(request: SuggestRequest): Promise<SuggestResult> {
    try {
      const { data, error } = await client.functions.invoke<unknown>('suggest-recipes', {
        body: request,
        timeout: AI_TIMEOUT_MS,
      })
      if (error) return { error: await aiErrorFrom(error) }
      const reply = suggestReplySchema.safeParse(data)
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
