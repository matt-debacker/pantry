import { BUILT_IN_REFERENCE } from './reference'
import type { Batch, BatchInput, Product, ProductInput, Reference } from './types'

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
  /** Changes a household product; shared products are read-only. */
  updateProduct(id: string, changes: Partial<ProductInput>): Promise<Product>
  listBatches(): Promise<Batch[]>
  addBatch(input: BatchInput): Promise<Batch>
  updateBatch(id: string, changes: Partial<BatchInput>): Promise<Batch>
  removeBatch(id: string): Promise<void>
  /** Calls back when another device changes data. Returns an unsubscribe function. */
  subscribe?(onChange: () => void): () => void
}

const LOCAL_HOUSEHOLD = 'local'

export class LocalInventoryStore implements InventoryStore {
  private readonly storage: Storage
  private readonly prefix: string

  constructor(storage: Storage = window.localStorage, prefix = 'pantry') {
    this.storage = storage
    this.prefix = prefix
  }

  private read<T>(name: string): T[] {
    try {
      const raw = this.storage.getItem(`${this.prefix}.${name}`)
      return raw ? (JSON.parse(raw) as T[]) : []
    } catch {
      return []
    }
  }

  private write<T>(name: string, rows: T[]) {
    this.storage.setItem(`${this.prefix}.${name}`, JSON.stringify(rows))
  }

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

  async addProduct(input: ProductInput) {
    const product: Product = {
      ...input,
      id: crypto.randomUUID(),
      householdId: LOCAL_HOUSEHOLD,
      barcode: null,
    }
    this.write('products', [...this.read<Product>('products'), product])
    return product
  }

  async updateProduct(id: string, changes: Partial<ProductInput>) {
    return this.change<Product>('products', id, changes)
  }

  async listBatches() {
    return this.read<Batch>('batches')
  }

  async addBatch(input: BatchInput) {
    const batch: Batch = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
    this.write('batches', [...this.read<Batch>('batches'), batch])
    return batch
  }

  async updateBatch(id: string, changes: Partial<BatchInput>) {
    return this.change<Batch>('batches', id, changes)
  }

  async removeBatch(id: string) {
    this.write(
      'batches',
      this.read<Batch>('batches').filter((batch) => batch.id !== id),
    )
  }
}
