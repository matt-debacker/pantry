/** A unit of measure (mirrors the units table). */
export interface Unit {
  code: string
  /** Plural label, used for any amount but 1 ("2 cans"). */
  label: string
  /** Singular label, used for an amount of exactly 1 ("1 can"). */
  labelOne: string
  /** Units convert only within the same dimension. */
  dimension: 'weight' | 'volume' | 'each'
  /** Factor to the dimension's base unit (g, ml or count); null when it doesn't convert. */
  toBase: number | null
  /** One of the spec's inventory units, as opposed to recipe-only units like tbsp. */
  forInventory: boolean
}

/** A food category (mirrors the categories table). */
export interface Category {
  code: string
  label: string
  /** Pre-fills the expiry date when a batch is added. */
  shelfLifeDays: number
}

/** Units and categories, loaded once from the database. */
export interface Reference {
  units: Unit[]
  categories: Category[]
}

export const LOCATIONS = ['pantry', 'fridge', 'freezer'] as const
export type Location = (typeof LOCATIONS)[number]

export const LOCATION_LABELS: Record<Location, string> = {
  pantry: 'Pantry',
  fridge: 'Fridge',
  freezer: 'Freezer',
}

/**
 * What something is, defined once. A shared product (householdId null) comes
 * from the barcode catalogue and is read-only; a household product is the
 * household's own and can be renamed.
 */
export interface Product {
  id: string
  householdId: string | null
  name: string
  brand: string | null
  category: string
  barcode: string | null
  /** Size of one package, such as 500 g, when known (filled from barcode lookups). */
  packageSize: number | null
  packageUnit: string | null
  /** What one package holds, such as 1 box = 20 bags. Missing or null when not set. */
  pack?: PackContents | null
  /**
   * Where the household last kept it, even if it has since run out. Kept by the store as batches
   * are added and moved. Missing or null when it was never stocked, and on shared products.
   */
  lastLocation?: Location | null
}

/** One `unit` (a box) holds `amount` of `contentsUnit` (20 bags), for one product. */
export interface PackContents {
  unit: string
  amount: number
  contentsUnit: string
}

export type ProductInput = Pick<Product, 'name' | 'brand' | 'category'> &
  Partial<Pick<Product, 'barcode' | 'packageSize' | 'packageUnit' | 'pack'>>

/**
 * A household's stock of one product from one purchase, with its own
 * quantity, unit, location and expiry date.
 */
export interface Batch {
  id: string
  productId: string
  quantity: number
  unit: string
  location: Location
  /** Local calendar date as YYYY-MM-DD, or null when it doesn't expire. */
  expiryDate: string | null
  createdAt: string
}

export type BatchInput = Omit<Batch, 'id' | 'createdAt'>

/** One checked line of a receipt, to add to the pantry. Its product is found or created by name. */
export interface ReceiptItem extends Omit<BatchInput, 'productId'> {
  name: string
  category: string
  /** The receipt lines it was printed as (see receiptKey), to know them again next time. */
  receiptKeys: string[]
}

/** The product a receipt line stood for last time. */
export interface ReceiptMatch {
  receiptKey: string
  productId: string
}

/** A batch with its product attached, as the screens use it. */
export interface StockedBatch extends Batch {
  product: Product
}
