import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ScanPrefill } from '../inventory/BatchForm'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import { Sheet } from '../ui/Sheet'
import { lookupBarcode, type BarcodeResult } from '@shelftotable/core/barcode/lookup'
import { toPrefill } from './prefill'
import { ScannerScreen } from './ScannerScreen'

/**
 * Scanning a barcode for the add form: the camera sheet, then "Looking up…" while the code is
 * looked up, then `onPrefill` with what the form should fill in.
 */
export function ScanFlow({
  store,
  error,
  onPrefill,
  onCancel,
}: {
  store: InventoryStore
  /** An error to show above the camera. */
  error?: ReactNode
  onPrefill: (scan: ScanPrefill) => void
  onCancel: () => void
}) {
  const [barcode, setBarcode] = useState<string | null>(null)
  // Read through a ref, so a new callback each render doesn't restart the lookup.
  const done = useRef(onPrefill)
  useEffect(() => {
    done.current = onPrefill
  })

  useEffect(() => {
    if (!barcode) return
    let cancelled = false
    lookupBarcode(barcode, store)
      .catch((err: unknown): BarcodeResult => {
        // Anything unexpected still ends at the form, never a stuck "Looking up…".
        console.warn('Barcode lookup failed', err)
        return { kind: 'unavailable', barcode }
      })
      .then((result) => {
        if (!cancelled) done.current(toPrefill(result))
      })
    return () => {
      cancelled = true
    }
  }, [barcode, store])

  if (barcode) {
    return (
      <Sheet label="Looking up" onClose={onCancel}>
        <p role="status">Looking up {barcode}…</p>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </Sheet>
    )
  }
  return (
    <Sheet
      label="Scan a barcode"
      onClose={onCancel}
      closeOn="escape"
      className="scanner-sheet"
      handle={false}
    >
      {error}
      <ScannerScreen onDetected={setBarcode} onCancel={onCancel} />
    </Sheet>
  )
}
