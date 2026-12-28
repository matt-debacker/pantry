import { useState } from 'react'
import { InventoryScreen } from '../../src/inventory/InventoryScreen'
import { LocalRecipeStore } from '@shelftotable/core/recipes/store'
import { HouseholdData } from '../../src/household/HouseholdData'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { AddRequest } from '../../src/nav/AddSheet'
import type { ScanReceipt } from '../../src/receipts/ReceiptScan'
import { AiSetting } from '../../src/recipes/AiSetting'
import { useRecipeIdeas } from '../../src/recipes/useRecipeIdeas'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'

/**
 * The Pantry screen with stand-ins for the Add sheet's picks, and for the Household tab's AI
 * setting.
 */
export function ScreenWithAdd({
  store,
  scanReceipt,
  suggest,
}: {
  store: InventoryStore
  scanReceipt?: ScanReceipt
  suggest?: SuggestClient
}) {
  const ideas = useRecipeIdeas(suggest)
  const [inHousehold, setInHousehold] = useState(false)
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
      <button type="button" onClick={() => pick('scanReceipt')}>
        Pick receipt scan
      </button>
      <InventoryScreen
        request={request}
        search={search}
        onSearch={setSearch}
        ideas={ideas}
        scanReceipt={scanReceipt}
        onOpenAiSetting={() => setInHousehold(true)}
      />
      {inHousehold && <AiSetting ideas={ideas} />}
    </HouseholdData>
  )
}
