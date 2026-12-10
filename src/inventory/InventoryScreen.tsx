import { useEffect, useMemo, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import { lookupBarcode, type BarcodeResult } from '../barcode/lookup'
import { toPrefill } from '../barcode/prefill'
import { ScannerScreen } from '../barcode/ScannerScreen'
import { Sheet } from '../ui/Sheet'
import { BatchForm, type ScanPrefill } from './BatchForm'
import { BatchList } from './BatchList'
import type { InventoryStore } from './store'
import type { StockedBatch } from './types'
import { useInventory } from './useInventory'

type View =
  | { name: 'list' }
  | { name: 'add'; scan?: ScanPrefill }
  | { name: 'edit'; batch: StockedBatch }
  | { name: 'scan' }
  | { name: 'lookingUp'; barcode: string }

export function InventoryScreen({
  store,
  request,
}: {
  store: InventoryStore
  /** A pick from the Add sheet: open the scanner or the add form. */
  request?: AddRequest | null
}) {
  const inventory = useInventory(store)
  const { reference, products, batches, loading, error } = inventory
  const [view, setView] = useState<View>(() => viewFor(request))
  const toList = () => setView({ name: 'list' })

  // A new pick while this screen is already open. Picking Add item again keeps a half-filled
  // add form; any other pick starts what was asked for.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    if (!(request.action === 'item' && view.name === 'add')) setView(viewFor(request))
  }

  const lookingUp = view.name === 'lookingUp' ? view.barcode : null
  useEffect(() => {
    if (!lookingUp) return
    let cancelled = false
    lookupBarcode(lookingUp, store)
      .catch((err: unknown): BarcodeResult => {
        // Anything unexpected still ends at the form, never a stuck "Looking up…".
        console.warn('Barcode lookup failed', err)
        return { kind: 'unavailable', barcode: lookingUp }
      })
      .then((result) => {
        if (!cancelled) setView({ name: 'add', scan: toPrefill(result) })
      })
    return () => {
      cancelled = true
    }
  }, [lookingUp, store])

  const categoryLabels = useMemo(
    () => Object.fromEntries((reference?.categories ?? []).map((c) => [c.code, c.label])),
    [reference],
  )

  // The unit of each product's newest batch, so adding it again defaults to that unit.
  const lastUnits = useMemo(() => {
    const units: Record<string, string> = {}
    const oldestFirst = [...batches].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    for (const b of oldestFirst) units[b.productId] = b.unit
    return units
  }, [batches])

  if (loading || !reference) {
    return (
      <>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {loading && <p role="status">Loading…</p>}
      </>
    )
  }

  const errorLine = error && (
    <p role="alert" className="error">
      {error}
    </p>
  )

  return (
    <>
      {view.name === 'list' && errorLine}
      <BatchList
        items={batches}
        units={reference.units}
        categoryLabels={categoryLabels}
        onEdit={(batch) => setView({ name: 'edit', batch })}
        onUseSome={(batch, amount) => void inventory.consume(batch, amount)}
        onUseUp={(batch) => void inventory.removeBatch(batch)}
        onDelete={(batch) => void inventory.removeBatch(batch)}
      />

      {view.name === 'scan' && (
        <Sheet
          label="Scan a barcode"
          onClose={toList}
          closeOn="escape"
          className="scanner-sheet"
          handle={false}
        >
          {errorLine}
          <ScannerScreen
            onDetected={(barcode) => setView({ name: 'lookingUp', barcode })}
            onCancel={toList}
          />
        </Sheet>
      )}

      {view.name === 'lookingUp' && (
        <Sheet label="Looking up" onClose={toList}>
          <p role="status">Looking up {view.barcode}…</p>
          <button type="button" onClick={toList}>
            Cancel
          </button>
        </Sheet>
      )}

      {view.name === 'add' && (
        <Sheet label="Add item" onClose={toList} closeOn="buttons" className="form-sheet">
          {errorLine}
          <BatchForm
            key={view.scan?.barcode ?? 'manual'}
            reference={reference}
            products={products}
            lastUnits={lastUnits}
            scan={view.scan}
            onSubmit={async (form) => {
              if (await inventory.addStock(form)) toList()
            }}
            onCancel={toList}
          />
        </Sheet>
      )}

      {view.name === 'edit' && (
        <Sheet
          label={`Edit ${view.batch.product.name}`}
          onClose={toList}
          closeOn="buttons"
          className="form-sheet"
        >
          {errorLine}
          <BatchForm
            reference={reference}
            products={products}
            initial={{
              name: view.batch.product.name,
              category: view.batch.product.category,
              quantity: view.batch.quantity,
              unit: view.batch.unit,
              location: view.batch.location,
              expiryDate: view.batch.expiryDate,
            }}
            onSubmit={async (form) => {
              if (await inventory.editStock(view.batch, form)) toList()
            }}
            onCancel={toList}
          />
        </Sheet>
      )}
    </>
  )
}

/** The view an Add sheet pick opens; anything else starts on the list. */
function viewFor(request: AddRequest | null | undefined): View {
  if (request?.action === 'scan') return { name: 'scan' }
  if (request?.action === 'item') return { name: 'add' }
  return { name: 'list' }
}
