import { useCallback, useMemo } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type {
  Batch,
  Location,
  PackContents,
  Product,
  ProductInput,
  ReceiptItem,
  Reference,
  StockedBatch,
} from '@shelftotable/core/inventory/types'
import { useStoreData } from '../household/useStoreData'

/** What the batch form collects. The product is picked or created by name. */
export interface StockForm {
  name: string
  category: string
  quantity: number
  unit: string
  location: Location
  expiryDate: string | null
  /** What one package holds, saved on the product; null clears it, undefined leaves it. */
  pack?: PackContents | null
  /** Set when the item was scanned: saved with the product so the next scan finds it. */
  scan?: ScanDetails
}

export interface ScanDetails {
  barcode: string
  brand: string | null
  packageSize: number | null
  packageUnit: string | null
}

const key = (name: string) => name.trim().toLowerCase()

const samePack = (a: PackContents | null, b: PackContents | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.unit === b.unit &&
    a.amount === b.amount &&
    a.contentsUnit === b.contentsUnit)

/** Finds a product by barcode, preferring the household's own over shared ones. */
export function findByCode(products: Product[], barcode: string): Product | undefined {
  const matches = products.filter((p) => p.barcode === barcode)
  return matches.find((p) => p.householdId !== null) ?? matches[0]
}

/** Finds a product by name, preferring the household's own over shared ones. */
export function findProduct(products: Product[], name: string): Product | undefined {
  const matches = products.filter((p) => key(p.name) === key(name))
  return matches.find((p) => p.householdId !== null) ?? matches[0]
}

/**
 * The product a name stands for in a form opened from `origin` (the item being edited or
 * scanned): still `origin` while the name matches it, else whichever product has that name.
 */
export function productForName(
  products: Product[],
  origin: Product | undefined,
  name: string,
): Product | undefined {
  return origin && key(origin.name) === key(name) ? origin : findProduct(products, name)
}

/**
 * Whether saving `origin` under this name renames it. Another item's name means that item
 * instead, and shared products are read-only.
 */
export function isRename(products: Product[], origin: Product, name: string): boolean {
  const newName = name.trim()
  if (origin.householdId === null || !newName || newName === origin.name.trim()) return false
  return (productForName(products, origin, newName) ?? origin) === origin
}

interface State {
  reference: Reference | null
  products: Product[]
  batches: Batch[]
}

const EMPTY: State = { reference: null, products: [], batches: [] }

/** Loads the household's stock and changes it. HouseholdData calls this once for all screens. */
export function useInventory(store: InventoryStore) {
  const load = useCallback(async (): Promise<State> => {
    const [reference, products, batches] = await Promise.all([
      store.loadReference(),
      store.listProducts(),
      store.listBatches(),
    ])
    return { reference, products, batches }
  }, [store])
  const { data: state, run, ...status } = useStoreData(store, load, EMPTY)

  // The unit of each product's newest batch, so adding it again defaults to that unit.
  const lastUnits = useMemo(() => {
    const units: Record<string, string> = {}
    const oldestFirst = [...state.batches].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    for (const b of oldestFirst) units[b.productId] = b.unit
    return units
  }, [state.batches])

  const stocked = useMemo<StockedBatch[]>(() => {
    const byId = new Map(state.products.map((p) => [p.id, p]))
    return state.batches.flatMap((b) => {
      const product = byId.get(b.productId)
      return product ? [{ ...b, product }] : []
    })
  }, [state])

  /**
   * Returns the product for the form: the one being edited or with the scanned
   * barcode, else the one with its name, else a new household product. A
   * household product takes the form's category, is renamed when the person
   * edited its name, and picks up a scanned barcode it didn't have. (A product
   * holds one barcode, so one found by name that already has another keeps its
   * own.) A shared product given a new name becomes the household's own.
   */
  async function resolveProduct(
    form: StockForm,
    edited?: Product,
    products = state.products,
  ): Promise<Product> {
    const { scan } = form
    const origin = edited ?? (scan && findByCode(products, scan.barcode))
    const renamed = origin !== undefined && isRename(products, origin, form.name)
    const existing = renamed ? origin : productForName(products, origin, form.name)
    if (!existing) {
      return store.addProduct({
        name: form.name.trim(),
        category: form.category,
        brand: scan?.brand ?? null,
        ...(form.pack && { pack: form.pack }),
        ...(scan && {
          barcode: scan.barcode,
          packageSize: scan.packageSize,
          packageUnit: scan.packageUnit,
        }),
      })
    }
    if (existing.householdId !== null) {
      const changes: Partial<ProductInput> = {}
      if (existing.category !== form.category) changes.category = form.category
      if (renamed) changes.name = form.name.trim()
      if (form.pack !== undefined && !samePack(existing.pack ?? null, form.pack)) {
        changes.pack = form.pack
      }
      // A barcode belongs to one product, so only attach one nobody has yet.
      if (scan && !existing.barcode && !findByCode(products, scan.barcode)) {
        changes.barcode = scan.barcode
        if (existing.packageSize === null && scan.packageSize !== null) {
          changes.packageSize = scan.packageSize
          changes.packageUnit = scan.packageUnit
        }
      }
      if (Object.keys(changes).length > 0) return store.updateProduct(existing.id, changes)
    }
    return existing
  }

  /** Saves a new batch, and returns it with the product it belongs to. */
  async function addBatch(form: StockForm, products?: Product[]): Promise<StockedBatch> {
    const product = await resolveProduct(form, undefined, products)
    const batch = await store.addBatch({
      productId: product.id,
      quantity: form.quantity,
      unit: form.unit,
      location: form.location,
      expiryDate: form.expiryDate,
    })
    return { ...batch, product }
  }

  return {
    reference: state.reference,
    products: state.products,
    batches: stocked,
    lastUnits,
    ...status,
    /** Adds a batch and returns it, or null when that failed. */
    addStock: async (form: StockForm): Promise<StockedBatch | null> => {
      let added: StockedBatch | null = null
      await run(async () => {
        added = await addBatch(form)
      })
      return added
    },
    /**
     * Adds several batches, going on past any that fail, and says which were saved. `error` is
     * then the first failure's.
     */
    addManyStock: async (forms: StockForm[]): Promise<boolean[]> => {
      const saved: boolean[] = []
      await run(async () => {
        const failures: unknown[] = []
        // One at a time, so a second line of the same new food finds the product the first made.
        let products = state.products
        for (const form of forms) {
          try {
            const { product } = await addBatch(form, products)
            products = [...products.filter((p) => p.id !== product.id), product]
            saved.push(true)
          } catch (err) {
            failures.push(err)
            saved.push(false)
          }
        }
        if (failures.length > 0) throw failures[0]
      })
      return saved
    },
    /** Adds a whole receipt, or nothing when it fails, and takes bought items (ids) off the list. */
    addReceipt: (items: ReceiptItem[], boughtIds: string[]) =>
      run(() => store.addReceipt(items, boughtIds)),
    editStock: (batch: StockedBatch, form: StockForm) =>
      run(async () => {
        const product = await resolveProduct(form, batch.product)
        await store.updateBatch(batch.id, {
          productId: product.id,
          quantity: form.quantity,
          unit: form.unit,
          location: form.location,
          expiryDate: form.expiryDate,
        })
      }),
    /** "Used some": takes the amount off this batch, spilling into the product's other batches. */
    consume: (batch: StockedBatch, amount: number) => run(() => store.useSome(batch.id, amount)),
    removeBatch: (batch: StockedBatch) => run(() => store.removeBatch(batch.id)),
    restoreBatch: ({ product: _product, ...batch }: StockedBatch) =>
      run(() => store.restoreBatch(batch)),
  }
}
