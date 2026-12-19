import { useState } from 'react'
import { ScanFlow } from '../barcode/ScanFlow'
import { BatchForm, type ScanPrefill } from '../inventory/BatchForm'
import { Sheet } from '../ui/Sheet'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { useInventory } from '../inventory/useInventory'
import type { ShoppingLine } from '@shelftotable/core/shopping/lines'

/**
 * Adds a bought line to the pantry: the usual add form, filled in from the line, with the
 * category's default expiry date. "Scan barcode instead" fills it from a scan, keeping the
 * list's amount. `onAdded` runs once the batch is saved, to take the line off the list.
 */
export function StockLine({
  line,
  store,
  inventory,
  onAdded,
  onClose,
}: {
  line: ShoppingLine
  store: InventoryStore
  inventory: ReturnType<typeof useInventory>
  onAdded: () => Promise<unknown>
  onClose: () => void
}) {
  const [scanning, setScanning] = useState(false)
  const [scan, setScan] = useState<ScanPrefill | undefined>()
  const { reference } = inventory
  const error = inventory.error && (
    <p role="alert" className="error">
      {inventory.error}
    </p>
  )

  if (!reference) return null
  if (scanning) {
    return (
      <ScanFlow
        store={store}
        error={error}
        onPrefill={(next) => {
          setScan(next)
          setScanning(false)
        }}
        onCancel={() => setScanning(false)}
      />
    )
  }
  return (
    <Sheet label="Add to pantry" onClose={onClose} closeOn="buttons" className="form-sheet">
      {error}
      <BatchForm
        // A scan starts the form again from what it found.
        key={scan?.barcode ?? 'list'}
        reference={reference}
        products={inventory.products}
        lastUnits={inventory.lastUnits}
        scan={scan}
        fromList={{ name: line.name, quantity: line.amount, unit: line.unit }}
        action={
          !scan && (
            <button type="button" className="scan-instead" onClick={() => setScanning(true)}>
              Scan barcode instead
            </button>
          )
        }
        onSubmit={async (form) => {
          if (!(await inventory.addStock(form))) return
          // Saved: close before taking the line off, so a failed removal can't lead to a second add.
          onClose()
          await onAdded()
        }}
        onCancel={onClose}
      />
    </Sheet>
  )
}
