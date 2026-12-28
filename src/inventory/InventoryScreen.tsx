import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import { ScanFlow } from '../barcode/ScanFlow'
import { Sheet } from '../ui/Sheet'
import { BatchForm, type ScanPrefill } from './BatchForm'
import { BatchList } from './BatchList'
import { EmptyPantry } from './EmptyPantry'
import { matchesQuery } from './pantryView'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import type { AddedReceipt } from '../receipts/ReceiptCheck'
import { ReceiptScan, type ScanReceipt } from '../receipts/ReceiptScan'
import type { RecipeIdeas } from '../recipes/useRecipeIdeas'
import { useHouseholdData } from '../household/useHouseholdData'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { ErrorMessage } from '../ui/ErrorMessage'
import { ErrorToast } from '../ui/ErrorToast'
import { useUndo } from '../ui/useUndo'

type View =
  | { name: 'list' }
  | { name: 'add'; scan?: ScanPrefill }
  | { name: 'edit'; batch: StockedBatch }
  | { name: 'scan' }
  | { name: 'receipt' }

/** Whether a receipt is being scanned, and whether closing it would lose anything. */
export type OpenReceipt = 'empty' | 'unsaved' | null

export function InventoryScreen({
  request,
  openSoon,
  search,
  onSearch,
  ideas,
  scanReceipt,
  onReceipt,
  onScrollTo,
  onOpenAiSetting,
}: {
  /** A pick from the Add sheet: open the scanner, the receipt scan or the add form. */
  request?: AddRequest | null
  /** Goes up each time Use soon is to be opened. */
  openSoon?: number
  /** What is typed in the search box, held by the app so it outlasts a look at another tab. */
  search: string
  onSearch: (search: string) => void
  /** Holds the household's AI setting, which scanning a receipt needs on. */
  ideas: RecipeIdeas
  /** Reads a receipt; left out where scanning isn't available. */
  scanReceipt?: ScanReceipt
  /** Told when a receipt is opened or closed, and when there is something in it to lose. */
  onReceipt?: (open: OpenReceipt) => void
  /** Scrolls this screen, now or when it is next shown. */
  onScrollTo?: (top: number) => void
  /** Goes to the Household tab, where AI is turned on. */
  onOpenAiSetting?: () => void
}) {
  const { store, inventory } = useHouseholdData()
  const { reference, products, batches, lastUnits, loading, error } = inventory
  const [view, setView] = useState<View>(() => viewFor(request) ?? { name: 'list' })
  const toList = () => setView({ name: 'list' })
  const { offer: offerUndo, toast: undoToast } = useUndo()
  const [lastAdded, setLastAdded] = useState<StockedBatch | null>(null)

  // A new pick while this screen is already open. Picking Add item again keeps a half-filled
  // add form; any other pick starts what was asked for. Picks for other tabs change nothing here.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    const next = viewFor(request)
    if (next && !(next.name === 'add' && view.name === 'add')) setView(next)
  }

  const [receiptUnsaved, setReceiptUnsaved] = useState(false)
  const openReceipt = view.name !== 'receipt' ? null : receiptUnsaved ? 'unsaved' : 'empty'
  useEffect(() => {
    onReceipt?.(openReceipt)
    return () => onReceipt?.(null)
  }, [onReceipt, openReceipt])
  const toTop = useCallback(() => onScrollTo?.(0), [onScrollTo])

  const categoryLabels = useMemo(
    () => Object.fromEntries((reference?.categories ?? []).map((c) => [c.code, c.label])),
    [reference],
  )

  const errorLine = <ErrorMessage>{error}</ErrorMessage>

  if (loading || !reference) {
    return <LoadingOrRetry loading={loading} error={errorLine} onRetry={inventory.retry} />
  }

  async function markUsedUp(batch: StockedBatch) {
    if (!(await inventory.removeBatch(batch))) return
    offerUndo(`Removed ${batch.product.name}.`, () => void inventory.restoreBatch(batch))
  }

  function showAdded(batch: StockedBatch) {
    toList()
    if (!matchesQuery(batch, search)) onSearch('')
    setLastAdded(batch)
    offerUndo(`Added ${batch.product.name}.`)
  }

  function showReceiptAdded({ added, offList }: AddedReceipt) {
    toList()
    toTop()
    onSearch('')
    const items = added === 1 ? '1 item' : `${added} items`
    offerUndo(
      `Added ${items} to the pantry.${offList > 0 ? ` Took ${offList} off your shopping list.` : ''}`,
    )
  }

  if (view.name === 'receipt') {
    return (
      <ReceiptScan
        // Scan receipt picked again starts over.
        key={handled}
        ideas={ideas}
        scan={scanReceipt}
        onUnsaved={setReceiptUnsaved}
        onStep={toTop}
        onAdded={showReceiptAdded}
        onOpenSetting={onOpenAiSetting}
        onAddByHand={() => setView({ name: 'add' })}
        onCancel={() => {
          inventory.clearError()
          toList()
          toTop()
        }}
      />
    )
  }

  return (
    <>
      {view.name === 'list' && <ErrorToast onDismiss={inventory.clearError}>{error}</ErrorToast>}
      {/* An error takes the same spot, and matters more. Kept behind an open sheet, as screen
          readers only announce a message whose live region was there before it. */}
      {!error && undoToast}
      <BatchList
        items={batches}
        empty={
          <EmptyPantry
            ideas={ideas}
            onScanBarcode={() => setView({ name: 'scan' })}
            onScanReceipt={scanReceipt && (() => setView({ name: 'receipt' }))}
            onAddItem={() => setView({ name: 'add' })}
          />
        }
        added={lastAdded}
        openSoon={openSoon}
        query={search}
        onQuery={onSearch}
        units={reference.units}
        categoryLabels={categoryLabels}
        onEdit={(batch) => setView({ name: 'edit', batch })}
        onUseSome={(batch, amount) => void inventory.consume(batch, amount)}
        onUseUp={(batch) => void markUsedUp(batch)}
        onDelete={(batch) => void inventory.removeBatch(batch)}
      />

      {view.name === 'scan' && (
        <ScanFlow
          // A new Scan barcode pick starts the camera again.
          key={handled}
          store={store}
          error={errorLine}
          onPrefill={(scan) => setView({ name: 'add', scan })}
          onCancel={toList}
        />
      )}

      {view.name === 'add' && (
        <Sheet label="Add item" onClose={toList} closeOn="buttons" className="form-sheet">
          <BatchForm
            key={view.scan?.barcode ?? 'manual'}
            reference={reference}
            products={products}
            lastUnits={lastUnits}
            scan={view.scan}
            saveError={error}
            onSubmit={async (form) => {
              const added = await inventory.addStock(form)
              if (added) showAdded(added)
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
          <BatchForm
            reference={reference}
            products={products}
            editedProduct={view.batch.product}
            initial={{
              name: view.batch.product.name,
              category: view.batch.product.category,
              quantity: view.batch.quantity,
              unit: view.batch.unit,
              location: view.batch.location,
              expiryDate: view.batch.expiryDate,
            }}
            saveError={error}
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

/** The view an Add sheet pick opens, or null when it is for another tab. */
function viewFor(request: AddRequest | null | undefined): View | null {
  if (request?.action === 'scan') return { name: 'scan' }
  if (request?.action === 'scanReceipt') return { name: 'receipt' }
  if (request?.action === 'item') return { name: 'add' }
  return null
}
