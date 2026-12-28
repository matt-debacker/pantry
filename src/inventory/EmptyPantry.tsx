import { useEffect } from 'react'
import type { RecipeIdeas } from '../recipes/useRecipeIdeas'
import { Icon } from '../ui/icons'

interface Props {
  /** Holds the household's AI setting, which scanning a receipt needs on. */
  ideas: RecipeIdeas
  onScanBarcode: () => void
  /** Leave out where receipts can't be read. */
  onScanReceipt?: () => void
  onAddItem: () => void
}

/** What a pantry with no food shows: the ways to put some in it. */
export function EmptyPantry({ ideas, onScanBarcode, onScanReceipt, onAddItem }: Props) {
  const { on, loadSetting } = ideas
  useEffect(() => void loadSetting(), [loadSetting])

  return (
    <div className="empty-pantry">
      <span className="empty-art">
        <Icon name="jar" size={44} />
      </span>
      <h2>Your pantry is empty</h2>
      <p>Add the food you have at home to see what to use first and what you can cook.</p>
      <div className="stacked-actions">
        <button type="button" className="primary" onClick={onScanBarcode}>
          <Icon name="scan" size={20} />
          Scan barcode
        </button>
        {on && onScanReceipt && (
          <button type="button" onClick={onScanReceipt}>
            <Icon name="receipt" size={20} />
            Scan receipt
          </button>
        )}
        <button type="button" onClick={onAddItem}>
          <Icon name="jar" size={20} />
          Add item
        </button>
      </div>
    </div>
  )
}
