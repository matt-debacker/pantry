import { Fragment } from 'react'
import { Icon, type IconName } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import type { Tab } from './TabBar'

export type AddAction =
  'scan' | 'scanReceipt' | 'item' | 'recipe' | 'importRecipe' | 'importPhoto' | 'listItem'

/** A pick from the sheet; `id` changes on every pick so the same action can repeat. */
export interface AddRequest {
  action: AddAction
  id: number
}

const GROUPS: {
  heading: string
  tab: Tab
  actions: { action: AddAction; label: string; icon: IconName }[]
}[] = [
  {
    heading: 'Pantry',
    tab: 'pantry',
    actions: [
      { action: 'scan', label: 'Scan barcode', icon: 'scan' },
      { action: 'scanReceipt', label: 'Scan receipt', icon: 'receipt' },
      { action: 'item', label: 'Add item', icon: 'jar' },
    ],
  },
  {
    heading: 'Recipes',
    tab: 'recipes',
    actions: [
      { action: 'recipe', label: 'New recipe', icon: 'book' },
      { action: 'importRecipe', label: 'Import from link', icon: 'link' },
      { action: 'importPhoto', label: 'Import from photo', icon: 'camera' },
    ],
  },
  {
    heading: 'Shopping list',
    tab: 'shopping',
    actions: [{ action: 'listItem', label: 'Add to list', icon: 'cart' }],
  },
]

/** The menu behind the Add button: the same options in the same order on every tab. */
export function AddSheet({
  onPick,
  onClose,
}: {
  /** The picked action and the tab it belongs to. */
  onPick: (action: AddAction, tab: Tab) => void
  onClose: () => void
}) {
  return (
    <Sheet label="Add" onClose={onClose} className="add-sheet">
      <h2>Add</h2>
      {GROUPS.map(({ heading, tab, actions }) => (
        <Fragment key={tab}>
          <h3 className="overline">{heading}</h3>
          <ul className="sheet-options">
            {actions.map(({ action, label, icon }) => (
              <li key={action}>
                <button type="button" className="sheet-option" onClick={() => onPick(action, tab)}>
                  <span className="sheet-icon">
                    <Icon name={icon} size={20} />
                  </span>
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </Sheet>
  )
}
