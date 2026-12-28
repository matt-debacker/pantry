import type { SupabaseClient } from '@supabase/supabase-js'
// The Edge Function's own contract, so the app and the function can't drift apart.
import {
  MAX_RECEIPT_PHOTOS,
  receiptReplySchema,
  type ReceiptReply,
  type ReceiptRequest,
} from '../../../../supabase/functions/_shared/receipt.ts'
import { toISODate } from '../inventory/dates'
import type { Reference } from '../inventory/types'
import { photoBase64 } from '../recipes/photoClient'
import { aiErrorFrom, type SuggestError } from '../recipes/suggestClient'

export { MAX_RECEIPT_PHOTOS }
export type { ReceiptReply }

/** Why a receipt couldn't be read. "no_items" means Claude looked and found none. */
export type ReceiptFailure = SuggestError | 'no_items'

export type ReceiptResult = { receipt: ReceiptReply } | { error: ReceiptFailure }

/** A little longer than the function gives Claude for a long receipt. */
const RECEIPT_TIMEOUT_MS = 95_000

/**
 * Has Claude read a receipt from one to three photos (JPEG data URLs), which nobody keeps. Each
 * call counts towards the household's daily cap. Never rejects: any failure is an error code.
 */
export async function scanReceipt(
  client: SupabaseClient,
  photos: string[],
  { units, categories }: Reference,
): Promise<ReceiptResult> {
  const body: ReceiptRequest = {
    photos: photos.map(photoBase64),
    today: toISODate(new Date()),
    // Only those a batch can be counted in.
    units: units.filter((unit) => unit.forInventory).map((unit) => unit.code),
    categories: categories.map((category) => category.code),
  }
  try {
    const { data, error } = await client.functions.invoke<unknown>('scan-receipt', {
      body,
      timeout: RECEIPT_TIMEOUT_MS,
    })
    if (error) return { error: await aiErrorFrom(error) }
    const reply = receiptReplySchema.safeParse(data)
    if (!reply.success) return { error: 'unavailable' }
    return reply.data.lines.length > 0 ? { receipt: reply.data } : { error: 'no_items' }
  } catch {
    return { error: 'unavailable' }
  }
}
