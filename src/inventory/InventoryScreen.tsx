import { useMemo, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import { ScanFlow } from '../barcode/ScanFlow'
import { Sheet } from '../ui/Sheet'
import { BatchForm, type ScanPrefill } from './BatchForm'
import { BatchList } from './BatchList'
import { matchesQuery } from './pantryView'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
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

export function InventoryScreen({
  request,
  search,
  onSearch,
}: {
  /** A pick from the Add sheet: open the scanner or the add form. */
  request?: AddRequest | null
  /** What is typed in the search box, held by the app so it outlasts a look at another tab. */
  search: string
  onSearch: (search: string) => void
}) {
  const { store, inventory } = useHouseholdData()
  const { reference, products, batches, lastUnits, loading, error } = inventory
  const [view, setView] = useState<View>(() => viewFor(request))
  const toList = () => setView({ name: 'list' })
  const { offer: offerUndo, toast: undoToast } = useUndo()
  const [lastAdded, setLastAdded] = useState<StockedBatch | null>(null)

  // A new pick while this screen is already open. Picking Add item again keeps a half-filled
  // add form; any other pick starts what was asked for.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    if (!(request.action === 'item' && view.name === 'add')) setView(viewFor(request))
  }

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

  return (
    <>
      {view.name === 'list' && <ErrorToast onDismiss={inventory.clearError}>{error}</ErrorToast>}
      {/* An error takes the same spot, and matters more. Kept behind an open sheet, as screen
          readers only announce a message whose live region was there before it. */}
      {!error && undoToast}
      <BatchList
        items={batches}
        added={lastAdded}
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

/** The view an Add sheet pick opens; anything else starts on the list. */
function viewFor(request: AddRequest | null | undefined): View {
  if (request?.action === 'scan') return { name: 'scan' }
  if (request?.action === 'item') return { name: 'add' }
  return { name: 'list' }
}
