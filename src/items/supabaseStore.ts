import type { SupabaseClient } from '@supabase/supabase-js'
import type { ItemStore } from './store'
import type { Category, Item, ItemInput, Location, Unit } from './types'

interface ItemRow {
  id: string
  name: string
  quantity: number | string
  unit: Unit
  location: Location
  category: Category
  expiry_date: string | null
  created_at: string
}

const COLUMNS = 'id, name, quantity, unit, location, category, expiry_date, created_at'

function fromRow(row: ItemRow): Item {
  return {
    id: row.id,
    name: row.name,
    quantity: Number(row.quantity),
    unit: row.unit,
    location: row.location,
    category: row.category,
    expiryDate: row.expiry_date,
    createdAt: row.created_at,
  }
}

function toRow(input: Partial<ItemInput>) {
  const row: Record<string, unknown> = {}
  if (input.name !== undefined) row.name = input.name
  if (input.quantity !== undefined) row.quantity = input.quantity
  if (input.unit !== undefined) row.unit = input.unit
  if (input.location !== undefined) row.location = input.location
  if (input.category !== undefined) row.category = input.category
  if (input.expiryDate !== undefined) row.expiry_date = input.expiryDate
  return row
}

/**
 * Reads and writes the items table. Row-level security limits rows to the
 * signed-in user's household, and household_id defaults to it on insert.
 */
export class SupabaseItemStore implements ItemStore {
  private readonly client: SupabaseClient

  constructor(client: SupabaseClient) {
    this.client = client
  }

  async list() {
    const { data, error } = await this.client.from('items').select(COLUMNS)
    if (error) throw error
    return (data as ItemRow[]).map(fromRow)
  }

  async add(input: ItemInput) {
    const { data, error } = await this.client
      .from('items')
      .insert(toRow(input))
      .select(COLUMNS)
      .single()
    if (error) throw error
    return fromRow(data as ItemRow)
  }

  async update(id: string, changes: Partial<ItemInput>) {
    const { data, error } = await this.client
      .from('items')
      .update(toRow(changes))
      .eq('id', id)
      .select(COLUMNS)
      .single()
    if (error) throw error
    return fromRow(data as ItemRow)
  }

  async remove(id: string) {
    const { error } = await this.client.from('items').delete().eq('id', id)
    if (error) throw error
  }

  subscribe(onChange: () => void) {
    const channel = this.client
      .channel('items-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, onChange)
      .subscribe()
    return () => {
      void this.client.removeChannel(channel)
    }
  }
}
