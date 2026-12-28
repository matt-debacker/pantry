import type { SupabaseClient } from '@supabase/supabase-js'
import type { InventoryStore } from './store'
import type {
  Batch,
  BatchInput,
  Location,
  Product,
  ProductInput,
  ReceiptItem,
  Reference,
  Unit,
} from './types'
import { unwrap } from '../lib/supabaseError'

interface UnitRow {
  code: string
  label: string
  label_one: string
  dimension: Unit['dimension']
  to_base: number | string | null
  for_inventory: boolean
}

interface CategoryRow {
  code: string
  label: string
  shelf_life_days: number
}

interface ProductRow {
  id: string
  household_id: string | null
  name: string
  brand: string | null
  category: string
  barcode: string | null
  package_size: number | string | null
  package_unit: string | null
  pack_unit: string | null
  pack_contents_amount: number | string | null
  pack_contents_unit: string | null
  last_location: Location | null
}

interface BatchRow {
  id: string
  product_id: string
  quantity: number | string
  unit: string
  location: Location
  expiry_date: string | null
  created_at: string
}

const PRODUCT_COLUMNS =
  'id, household_id, name, brand, category, barcode, package_size, package_unit, pack_unit, pack_contents_amount, pack_contents_unit, last_location'
const BATCH_COLUMNS = 'id, product_id, quantity, unit, location, expiry_date, created_at'

const toProduct = (row: ProductRow): Product => ({
  id: row.id,
  householdId: row.household_id,
  name: row.name,
  brand: row.brand,
  category: row.category,
  barcode: row.barcode,
  packageSize: row.package_size === null ? null : Number(row.package_size),
  packageUnit: row.package_unit,
  pack:
    row.pack_unit === null || row.pack_contents_unit === null
      ? null
      : {
          unit: row.pack_unit,
          amount: Number(row.pack_contents_amount),
          contentsUnit: row.pack_contents_unit,
        },
  lastLocation: row.last_location,
})

const toBatch = (row: BatchRow): Batch => ({
  id: row.id,
  productId: row.product_id,
  quantity: Number(row.quantity),
  unit: row.unit,
  location: row.location,
  expiryDate: row.expiry_date,
  createdAt: row.created_at,
})

function productRow(input: Partial<ProductInput>) {
  const row: Record<string, unknown> = {}
  if (input.name !== undefined) row.name = input.name
  if (input.brand !== undefined) row.brand = input.brand
  if (input.category !== undefined) row.category = input.category
  if (input.barcode !== undefined) row.barcode = input.barcode
  if (input.packageSize !== undefined) row.package_size = input.packageSize
  if (input.packageUnit !== undefined) row.package_unit = input.packageUnit
  if (input.pack !== undefined) {
    row.pack_unit = input.pack?.unit ?? null
    row.pack_contents_amount = input.pack?.amount ?? null
    row.pack_contents_unit = input.pack?.contentsUnit ?? null
  }
  return row
}

function batchRow(input: Partial<BatchInput>) {
  const row: Record<string, unknown> = {}
  if (input.productId !== undefined) row.product_id = input.productId
  if (input.quantity !== undefined) row.quantity = input.quantity
  if (input.unit !== undefined) row.unit = input.unit
  if (input.location !== undefined) row.location = input.location
  if (input.expiryDate !== undefined) row.expiry_date = input.expiryDate
  return row
}

/**
 * Reads and writes the Supabase tables. Row-level security limits rows to the
 * signed-in user's household, and household_id defaults to it on insert.
 */
export class SupabaseInventoryStore implements InventoryStore {
  private readonly client: SupabaseClient
  private reference?: Promise<Reference>

  constructor(client: SupabaseClient) {
    this.client = client
  }

  /** Units and categories only change with the database's setup, so they are read once. */
  loadReference() {
    this.reference ??= this.readReference().catch((err: unknown) => {
      // Try again next time, rather than keep the failure.
      this.reference = undefined
      throw err
    })
    return this.reference
  }

  private async readReference(): Promise<Reference> {
    const [units, categories] = await Promise.all([
      this.client.from('units').select('*').order('sort_order'),
      this.client.from('categories').select('*').order('sort_order'),
    ])
    return {
      units: unwrap<UnitRow[]>(units).map((u) => ({
        code: u.code,
        label: u.label,
        labelOne: u.label_one,
        dimension: u.dimension,
        toBase: u.to_base === null ? null : Number(u.to_base),
        forInventory: u.for_inventory,
      })),
      categories: unwrap<CategoryRow[]>(categories).map((c) => ({
        code: c.code,
        label: c.label,
        shelfLifeDays: c.shelf_life_days,
      })),
    }
  }

  async listProducts() {
    return unwrap<ProductRow[]>(await this.client.from('products').select(PRODUCT_COLUMNS)).map(
      toProduct,
    )
  }

  async addProduct(input: ProductInput) {
    const result = await this.client
      .from('products')
      .insert(productRow(input))
      .select(PRODUCT_COLUMNS)
      .single()
    return toProduct(unwrap<ProductRow>(result))
  }

  async findByBarcode(barcode: string) {
    const rows = unwrap<ProductRow[]>(
      await this.client.from('products').select(PRODUCT_COLUMNS).eq('barcode', barcode),
    ).map(toProduct)
    return rows.find((p) => p.householdId !== null) ?? rows[0]
  }

  async updateProduct(id: string, changes: Partial<ProductInput>) {
    const result = await this.client
      .from('products')
      .update(productRow(changes))
      .eq('id', id)
      .select(PRODUCT_COLUMNS)
      .single()
    return toProduct(unwrap<ProductRow>(result))
  }

  async listBatches() {
    return unwrap<BatchRow[]>(await this.client.from('batches').select(BATCH_COLUMNS)).map(toBatch)
  }

  async addBatch(input: BatchInput) {
    const result = await this.client
      .from('batches')
      .insert(batchRow(input))
      .select(BATCH_COLUMNS)
      .single()
    return toBatch(unwrap<BatchRow>(result))
  }

  async updateBatch(id: string, changes: Partial<BatchInput>) {
    const result = await this.client
      .from('batches')
      .update(batchRow(changes))
      .eq('id', id)
      .select(BATCH_COLUMNS)
      .single()
    return toBatch(unwrap<BatchRow>(result))
  }

  async removeBatch(id: string) {
    unwrap(await this.client.from('batches').delete().eq('id', id))
  }

  async restoreBatch(batch: Batch) {
    // Its own id and date too, so it is the same batch again. Who added it becomes whoever undid.
    const row = { ...batchRow(batch), id: batch.id, created_at: batch.createdAt }
    unwrap(await this.client.from('batches').insert(row))
  }

  async useSome(batchId: string, amount: number) {
    unwrap(await this.client.rpc('use_some', { batch_id: batchId, amount }))
  }

  async listReceiptMatches() {
    const result = await this.client.from('receipt_matches').select('receipt_key, product_id')
    return unwrap<{ receipt_key: string; product_id: string }[]>(result).map((row) => ({
      receiptKey: row.receipt_key,
      productId: row.product_id,
    }))
  }

  async addReceipt(items: ReceiptItem[], boughtIds: string[]) {
    // One call, so a failure part way can't leave half a receipt in the pantry.
    unwrap(
      await this.client.rpc('add_receipt', {
        items: items.map((item) => ({
          name: item.name,
          category: item.category,
          quantity: item.quantity,
          unit: item.unit,
          location: item.location,
          expiry_date: item.expiryDate,
          receipt_keys: item.receiptKeys,
        })),
        bought: boughtIds,
      }),
    )
  }

  subscribe(onChange: () => void) {
    const channel = this.client
      .channel(`inventory-changes-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'batches' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, onChange)
      .subscribe()
    return () => {
      void this.client.removeChannel(channel)
    }
  }
}
