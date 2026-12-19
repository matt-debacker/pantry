import type { InventoryStore } from '../inventory/store'
import type { Product } from '../inventory/types'
import {
  LookupUnavailableError,
  lookupOpenFoodFacts,
  type ProductSuggestion,
} from './openFoodFacts'

/** What a scanned barcode turned out to be. */
export type BarcodeResult =
  /** Someone in the household (or the shared catalogue) has saved this code. */
  | { kind: 'saved'; barcode: string; product: Product }
  /** Open Food Facts knows it; save it with the batch so the next scan finds it. */
  | { kind: 'suggested'; barcode: string; suggestion: ProductSuggestion }
  /** Nobody knows it yet: enter it by hand, and it's saved for next time. */
  | { kind: 'unknown'; barcode: string }
  /** Open Food Facts couldn't be reached (offline, or the service is down). */
  | { kind: 'unavailable'; barcode: string }

/**
 * Finds what a barcode is: the household's saved codes first, then Open Food
 * Facts. If the saved codes can't be read (offline with Supabase), it still
 * tries Open Food Facts, and reports "unavailable" when that fails too, so the
 * scan can always fall back to manual entry.
 */
export async function lookupBarcode(
  barcode: string,
  store: Pick<InventoryStore, 'findByBarcode'>,
  fetchFn: typeof fetch = fetch,
): Promise<BarcodeResult> {
  const product = await store.findByBarcode(barcode).catch((err: unknown) => {
    // Never blocks the scan, but a real store bug should still show up somewhere.
    console.warn('Could not read saved barcodes', err)
    return undefined
  })
  if (product) return { kind: 'saved', barcode, product }
  try {
    const suggestion = await lookupOpenFoodFacts(barcode, fetchFn)
    return suggestion ? { kind: 'suggested', barcode, suggestion } : { kind: 'unknown', barcode }
  } catch (err) {
    if (err instanceof LookupUnavailableError) return { kind: 'unavailable', barcode }
    throw err
  }
}
