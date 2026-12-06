import type { Item, ItemInput } from './types'

/**
 * Where items are kept. The app uses Supabase when it is configured and the
 * browser's local storage otherwise, so the screens work before setup.
 */
export interface ItemStore {
  list(): Promise<Item[]>
  add(input: ItemInput): Promise<Item>
  update(id: string, changes: Partial<ItemInput>): Promise<Item>
  remove(id: string): Promise<void>
  /** Calls back when another device changes items. Returns an unsubscribe function. */
  subscribe?(onChange: () => void): () => void
}

export class LocalItemStore implements ItemStore {
  private readonly storage: Storage
  private readonly key: string

  constructor(storage: Storage = window.localStorage, key = 'pantry.items') {
    this.storage = storage
    this.key = key
  }

  private read(): Item[] {
    try {
      const raw = this.storage.getItem(this.key)
      return raw ? (JSON.parse(raw) as Item[]) : []
    } catch {
      return []
    }
  }

  private write(items: Item[]) {
    this.storage.setItem(this.key, JSON.stringify(items))
  }

  async list() {
    return this.read()
  }

  async add(input: ItemInput) {
    const item: Item = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
    this.write([...this.read(), item])
    return item
  }

  async update(id: string, changes: Partial<ItemInput>) {
    const items = this.read()
    const index = items.findIndex((item) => item.id === id)
    if (index === -1) throw new Error('Item not found')
    const updated = { ...items[index], ...changes }
    items[index] = updated
    this.write(items)
    return updated
  }

  async remove(id: string) {
    this.write(this.read().filter((item) => item.id !== id))
  }
}
