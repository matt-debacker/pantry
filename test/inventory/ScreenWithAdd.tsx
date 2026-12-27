import { useState } from 'react'
import { InventoryScreen } from '../../src/inventory/InventoryScreen'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { HouseholdData } from '../../src/household/HouseholdData'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { AddRequest } from '../../src/nav/AddSheet'

/** The Pantry screen with stand-ins for the Add sheet's Add item and Scan barcode picks. */
export function ScreenWithAdd({ store }: { store: InventoryStore }) {
  const [recipeStore] = useState(() => new LocalRecipeStore(window.localStorage, 'test'))
  const [request, setRequest] = useState<AddRequest | null>(null)
  const [search, setSearch] = useState('')
  const pick = (action: AddRequest['action']) =>
    setRequest((prev) => ({ action, id: (prev?.id ?? 0) + 1 }))
  return (
    <HouseholdData store={store} recipeStore={recipeStore}>
      <button type="button" onClick={() => pick('item')}>
        Open add form
      </button>
      <button type="button" onClick={() => pick('scan')}>
        Open scanner
      </button>
      <InventoryScreen request={request} search={search} onSearch={setSearch} />
    </HouseholdData>
  )
}
