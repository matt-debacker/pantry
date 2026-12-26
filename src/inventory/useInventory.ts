import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type {
  Batch,
  Location,
  PackContents,
  Product,
  ProductInput,
  Reference,
  StockedBatch,
} from '@shelftotable/core/inventory/types'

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
function findByCode(products: Product[], barcode: string): Product | undefined {
  const matches = products.filter((p) => p.barcode === barcode)
  return matches.find((p) => p.householdId !== null) ?? matches[0]
}

/** Finds a product by name, preferring the household's own over shared ones. */
export function findProduct(products: Product[], name: string): Product | undefined {
  const matches = products.filter((p) => key(p.name) === key(name))
  return matches.find((p) => p.householdId !== null) ?? matches[0]
}

interface State {
  reference: Reference | null
  products: Product[]
  batches: Batch[]
}

export function useInventory(store: InventoryStore) {
  const [state, setState] = useState<State>({ reference: null, products: [], batches: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Only the newest load may update state, so a slow older one can't overwrite it.
  const latest = useRef(0)
  const reload = useCallback(() => {
    const request = ++latest.current
    return Promise.all([store.loadReference(), store.listProducts(), store.listBatches()]).then(
      ([reference, products, batches]) => {
        if (request !== latest.current) return
        setState({ reference, products, batches })
        setError(null)
        setLoading(false)
      },
      (err: unknown) => {
        if (request !== latest.current) return
        setError(err instanceof Error ? err.message : 'Could not load the inventory')
        setLoading(false)
      },
    )
  }, [store])

  useEffect(() => {
    void reload()
    return store.subscribe?.(() => void reload())
  }, [store, reload])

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

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action()
        await reload()
        return true
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Something went wrong'
        // Reload so the list shows the current stock, which may have changed under the user.
        await reload()
        setError(message)
        return false
      }
    },
    [reload],
  )

  /**
   * Returns the product for the form: the one with the scanned barcode, else the
   * one with its name, else a new household product. A household product takes
   * the form's category, is renamed when the person edited a scanned item's
   * name, and picks up a scanned barcode it didn't have. (A product holds one
   * barcode, so one found by name that already has another keeps its own.)
   */
  async function resolveProduct(form: StockForm): Promise<string> {
    const { scan } = form
    let byCode = scan && findByCode(state.products, scan.barcode)
    const renamed = byCode !== undefined && key(byCode.name) !== key(form.name)
    // Renamed to another item's name: it's that item. Renamed shared products are
    // read-only, so they become the household's own.
    if (renamed && (byCode?.householdId === null || findProduct(state.products, form.name))) {
      byCode = undefined
    }
    const existing = byCode ?? findProduct(state.products, form.name)
    if (!existing) {
      const created = await store.addProduct({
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
      return created.id
    }
    if (existing.householdId !== null) {
      const changes: Partial<ProductInput> = {}
      if (existing.category !== form.category) changes.category = form.category
      if (existing === byCode && renamed) changes.name = form.name.trim()
      if (form.pack !== undefined && !samePack(existing.pack ?? null, form.pack)) {
        changes.pack = form.pack
      }
      // A barcode belongs to one product, so only attach one nobody has yet.
      if (scan && !existing.barcode && !findByCode(state.products, scan.barcode)) {
        changes.barcode = scan.barcode
        if (existing.packageSize === null && scan.packageSize !== null) {
          changes.packageSize = scan.packageSize
          changes.packageUnit = scan.packageUnit
        }
      }
      if (Object.keys(changes).length > 0) await store.updateProduct(existing.id, changes)
    }
    return existing.id
  }

  return {
    reference: state.reference,
    products: state.products,
    batches: stocked,
    lastUnits,
    loading,
    error,
    /** Loads the stock again, after something other than this hook changed it. */
    reload,
    addStock: (form: StockForm) =>
      run(async () => {
        const productId = await resolveProduct(form)
        await store.addBatch({
          productId,
          quantity: form.quantity,
          unit: form.unit,
          location: form.location,
          expiryDate: form.expiryDate,
        })
      }),
    editStock: (batch: StockedBatch, form: StockForm) =>
      run(async () => {
        const productId = await resolveProduct(form)
        await store.updateBatch(batch.id, {
          productId,
          quantity: form.quantity,
          unit: form.unit,
          location: form.location,
          expiryDate: form.expiryDate,
        })
      }),
    /** "Used some": takes the amount off this batch, spilling into the product's other batches. */
    consume: (batch: StockedBatch, amount: number) => run(() => store.useSome(batch.id, amount)),
    removeBatch: (batch: StockedBatch) => run(() => store.removeBatch(batch.id)),
  }
}
