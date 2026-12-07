import { useMemo, useState } from 'react'
import { BatchForm } from './BatchForm'
import { BatchList } from './BatchList'
import type { InventoryStore } from './store'
import type { StockedBatch } from './types'
import { useInventory } from './useInventory'

type View = { name: 'list' } | { name: 'add' } | { name: 'edit'; batch: StockedBatch }

export function InventoryScreen({ store }: { store: InventoryStore }) {
  const inventory = useInventory(store)
  const { reference, products, batches, loading, error } = inventory
  const [view, setView] = useState<View>({ name: 'list' })
  const toList = () => setView({ name: 'list' })

  const categoryLabels = useMemo(
    () => Object.fromEntries((reference?.categories ?? []).map((c) => [c.code, c.label])),
    [reference],
  )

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

  return (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {view.name === 'add' && (
        <BatchForm
          reference={reference}
          products={products}
          onSubmit={async (form) => {
            if (await inventory.addStock(form)) toList()
          }}
          onCancel={toList}
        />
      )}

      {view.name === 'edit' && (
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
      )}

      {view.name === 'list' && (
        <BatchList
          items={batches}
          categoryLabels={categoryLabels}
          onAdd={() => setView({ name: 'add' })}
          onEdit={(batch) => setView({ name: 'edit', batch })}
          onUseSome={(batch, amount) => void inventory.consume(batch, amount)}
          onUseUp={(batch) => void inventory.removeBatch(batch)}
          onDelete={(batch) => void inventory.removeBatch(batch)}
        />
      )}
    </>
  )
}
