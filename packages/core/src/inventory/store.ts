import { LocalStore } from '../lib/localStore'
import { planConsumption } from './consume'
import { BUILT_IN_REFERENCE } from './reference'
import type {
  Batch,
  BatchInput,
  Product,
  ProductInput,
  ReceiptItem,
  ReceiptMatch,
  Reference,
  StockedBatch,
} from './types'

/**
 * Where inventory data is kept. The app uses Supabase when it is configured and
 * the browser's local storage otherwise, so the screens work before setup.
 */
export interface InventoryStore {
  loadReference(): Promise<Reference>
  /** Shared products plus this household's own. */
  listProducts(): Promise<Product[]>
  /** Adds a product for this household. */
  addProduct(input: ProductInput): Promise<Product>
  /**
   * The product saved with this barcode, preferring the household's own over a
   * shared one, or undefined when nobody has saved it yet.
   */
  findByBarcode(barcode: string): Promise<Product | undefined>
  /** Changes a household product; shared products are read-only. */
  updateProduct(id: string, changes: Partial<ProductInput>): Promise<Product>
  listBatches(): Promise<Batch[]>
  addBatch(input: BatchInput): Promise<Batch>
  updateBatch(id: string, changes: Partial<BatchInput>): Promise<Batch>
  removeBatch(id: string): Promise<void>
  /** Puts a removed batch back as it was, for Undo. */
  restoreBatch(batch: Batch): Promise<void>
  /**
   * "Used some": takes an amount (in the batch's unit) off a batch, spilling into
   * the product's other batches soonest-expiring first. All or nothing.
   */
  useSome(batchId: string, amount: number): Promise<void>
  /** Which products receipt lines stood for before. */
  listReceiptMatches(): Promise<ReceiptMatch[]>
  /**
   * Adds a receipt's items, remembers what its lines stood for, and takes the bought items (ids)
   * off the shopping list. All or nothing.
   */
  addReceipt(items: ReceiptItem[], boughtIds: string[]): Promise<void>
  /** Calls back when another device changes data. Returns an unsubscribe function. */
  subscribe?(onChange: () => void): () => void
}

const LOCAL_HOUSEHOLD = 'local'

export class LocalInventoryStore extends LocalStore implements InventoryStore {
  private change<T extends { id: string }>(name: string, id: string, changes: Partial<T>): T {
    const rows = this.read<T>(name)
    const index = rows.findIndex((row) => row.id === id)
    if (index === -1) throw new Error('Not found')
    rows[index] = { ...rows[index], ...changes }
    this.write(name, rows)
    return rows[index]
  }

  async loadReference() {
    return BUILT_IN_REFERENCE
  }

  async listProducts() {
    return this.read<Product>('products')
  }

  /** Mirrors the database's one-barcode-per-household rule. */
  private checkBarcode(barcode: string | null | undefined, exceptId?: string) {
    if (!barcode) return
    if (this.read<Product>('products').some((p) => p.barcode === barcode && p.id !== exceptId)) {
      throw new Error('Another item already has this barcode')
    }
  }

  async addProduct(input: ProductInput) {
    this.checkBarcode(input.barcode)
    const product: Product = {
      name: input.name,
      brand: input.brand,
      category: input.category,
      barcode: input.barcode ?? null,
      packageSize: input.packageSize ?? null,
      packageUnit: input.packageUnit ?? null,
      pack: input.pack ?? null,
      id: crypto.randomUUID(),
      householdId: LOCAL_HOUSEHOLD,
    }
    this.write('products', [...this.read<Product>('products'), product])
    return product
  }

  async findByBarcode(barcode: string) {
    return (await this.listProducts()).find((p) => p.barcode === barcode)
  }

  async updateProduct(id: string, changes: Partial<ProductInput>) {
    this.checkBarcode(changes.barcode, id)
    return this.change<Product>('products', id, changes)
  }

  async listBatches() {
    return this.read<Batch>('batches')
  }

  /** Matches the remember_location database trigger, so both stores behave the same. */
  private rememberLocation({ productId, location }: Batch) {
    this.write(
      'products',
      this.read<Product>('products').map((p) =>
        p.id === productId ? { ...p, lastLocation: location } : p,
      ),
    )
  }

  async addBatch(input: BatchInput) {
    const batch: Batch = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
    this.write('batches', [...this.read<Batch>('batches'), batch])
    this.rememberLocation(batch)
    return batch
  }

  async updateBatch(id: string, changes: Partial<BatchInput>) {
    const before = this.read<Batch>('batches').find((batch) => batch.id === id)
    const batch = this.change<Batch>('batches', id, changes)
    const moved = batch.location !== before?.location || batch.productId !== before.productId
    if (moved) this.rememberLocation(batch)
    return batch
  }

  async removeBatch(id: string) {
    this.write(
      'batches',
      this.read<Batch>('batches').filter((batch) => batch.id !== id),
    )
  }

  async restoreBatch(batch: Batch) {
    this.write('batches', [...this.read<Batch>('batches'), batch])
    this.rememberLocation(batch)
  }

  async useSome(batchId: string, amount: number) {
    // Matches the use_some database function, so both stores behave the same.
    if (!(amount > 0)) throw new Error('Enter an amount above 0')
    const products = await this.listProducts()
    const batches = this.read<Batch>('batches')
    const stocked = batches.flatMap((batch): StockedBatch[] => {
      const product = products.find((p) => p.id === batch.productId)
      return product ? [{ ...batch, product }] : []
    })
    const chosen = stocked.find((b) => b.id === batchId)
    if (!chosen) throw new Error('That item is no longer in the inventory')
    const left = new Map(
      planConsumption(chosen, amount, stocked, BUILT_IN_REFERENCE.units).map((c) => [
        c.batch.id,
        c.left,
      ]),
    )
    // One write, so a failure part way can't leave half the change saved.
    this.write(
      'batches',
      batches.flatMap((batch) => {
        const quantity = left.get(batch.id)
        if (quantity === undefined) return [batch]
        return quantity === 0 ? [] : [{ ...batch, quantity }]
      }),
    )
  }

  async listReceiptMatches() {
    return this.read<ReceiptMatch>('receiptMatches')
  }

  async addReceipt(items: ReceiptItem[], boughtIds: string[]) {
    // Matches the add_receipt database function. Everything is worked out before the first write.
    const products = await this.listProducts()
    const matches = new Map(
      (await this.listReceiptMatches()).map((match) => [match.receiptKey, match]),
    )
    const added = items.map((item): Batch => {
      const { name, category, receiptKeys, ...batch } = item
      const clean = name.trim()
      if (!clean) throw new Error('Enter a name')
      if (!(item.quantity > 0)) throw new Error(`Enter an amount above 0 for ${clean}`)
      let index = products.findIndex((p) => p.name.trim().toLowerCase() === clean.toLowerCase())
      if (index === -1) {
        index = products.length
        products.push({
          id: crypto.randomUUID(),
          householdId: LOCAL_HOUSEHOLD,
          name: clean,
          brand: null,
          category,
          barcode: null,
          packageSize: null,
          packageUnit: null,
        })
      }
      products[index] = { ...products[index], category, lastLocation: batch.location }
      const productId = products[index].id
      for (const receiptKey of receiptKeys) matches.set(receiptKey, { receiptKey, productId })
      return { ...batch, productId, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
    })
    this.write('products', products)
    this.write('batches', [...this.read<Batch>('batches'), ...added])
    this.write('receiptMatches', [...matches.values()])
    // The recipe store's data (same storage and prefix).
    this.write(
      'shoppingList',
      this.read<{ id: string }>('shoppingList').filter((item) => !boughtIds.includes(item.id)),
    )
  }
}
