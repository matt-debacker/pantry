/** Units a quantity can carry (matches the check constraint on items.unit). */
export const UNITS = ['g', 'kg', 'ml', 'L', 'cups', 'cans', 'count'] as const
export type Unit = (typeof UNITS)[number]

export const LOCATIONS = ['pantry', 'fridge', 'freezer'] as const
export type Location = (typeof LOCATIONS)[number]

export const LOCATION_LABELS: Record<Location, string> = {
  pantry: 'Pantry',
  fridge: 'Fridge',
  freezer: 'Freezer',
}

/**
 * Categories with the default shelf life used to pre-fill the expiry date
 * when an item is added. The user can always change the date.
 */
export const CATEGORIES = {
  produce: { label: 'Produce', shelfLifeDays: 7 },
  dairy: { label: 'Dairy', shelfLifeDays: 7 },
  meat_fish: { label: 'Meat & fish', shelfLifeDays: 3 },
  bakery: { label: 'Bakery', shelfLifeDays: 5 },
  frozen: { label: 'Frozen', shelfLifeDays: 90 },
  dry_goods: { label: 'Dry goods', shelfLifeDays: 365 },
  canned: { label: 'Canned', shelfLifeDays: 730 },
  condiments: { label: 'Condiments', shelfLifeDays: 180 },
  snacks: { label: 'Snacks', shelfLifeDays: 90 },
  beverages: { label: 'Beverages', shelfLifeDays: 180 },
  other: { label: 'Other', shelfLifeDays: 30 },
} as const

export type Category = keyof typeof CATEGORIES
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[]

/**
 * One batch of a product. Buying the same thing on different days creates
 * separate items, each with its own quantity and expiry date.
 */
export interface Item {
  id: string
  name: string
  quantity: number
  unit: Unit
  location: Location
  category: Category
  /** Local calendar date as YYYY-MM-DD, or null when it doesn't expire. */
  expiryDate: string | null
  createdAt: string
}

export type ItemInput = Omit<Item, 'id' | 'createdAt'>
