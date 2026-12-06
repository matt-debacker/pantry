import { useState } from 'react'
import { subtractQuantity } from './dates'
import { ItemForm } from './ItemForm'
import { ItemList } from './ItemList'
import type { ItemStore } from './store'
import type { Item } from './types'
import { useItems } from './useItems'

type View = { name: 'list' } | { name: 'add' } | { name: 'edit'; item: Item }

export function InventoryScreen({ store }: { store: ItemStore }) {
  const { items, loading, error, add, update, remove } = useItems(store)
  const [view, setView] = useState<View>({ name: 'list' })
  const toList = () => setView({ name: 'list' })

  return (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {view.name === 'add' && (
        <ItemForm
          onSubmit={async (input) => {
            if (await add(input)) toList()
          }}
          onCancel={toList}
        />
      )}

      {view.name === 'edit' && (
        <ItemForm
          item={view.item}
          onSubmit={async (input) => {
            if (await update(view.item.id, input)) toList()
          }}
          onCancel={toList}
        />
      )}

      {view.name === 'list' &&
        (loading ? (
          <p role="status">Loading…</p>
        ) : (
          <ItemList
            items={items}
            onAdd={() => setView({ name: 'add' })}
            onEdit={(item) => setView({ name: 'edit', item })}
            onUseSome={(item, amount) => {
              const left = subtractQuantity(item.quantity, amount)
              void (left === 0 ? remove(item.id) : update(item.id, { quantity: left }))
            }}
            onUseUp={(item) => void remove(item.id)}
            onDelete={(item) => void remove(item.id)}
          />
        ))}
    </>
  )
}
