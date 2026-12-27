import { Icon, type IconName } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import type { Tab } from './TabBar'

export type AddAction = 'scan' | 'item' | 'recipe' | 'importRecipe' | 'importPhoto' | 'listItem'

/** A pick from the sheet; `id` changes on every pick so the same action can repeat. */
export interface AddRequest {
  action: AddAction
  id: number
}

const ACTIONS: { action: AddAction; label: string; icon: IconName; tab: Tab }[] = [
  { action: 'scan', label: 'Scan barcode', icon: 'scan', tab: 'pantry' },
  { action: 'item', label: 'Add item', icon: 'jar', tab: 'pantry' },
  { action: 'recipe', label: 'New recipe', icon: 'book', tab: 'recipes' },
  { action: 'importRecipe', label: 'Import from link', icon: 'link', tab: 'recipes' },
  { action: 'importPhoto', label: 'Import from photo', icon: 'camera', tab: 'recipes' },
  { action: 'listItem', label: 'Add to list', icon: 'cart', tab: 'shopping' },
]

/** The menu behind the Add button: the current tab's actions first, then the rest. */
export function AddSheet({
  tab,
  onPick,
  onClose,
}: {
  tab: Tab
  /** The picked action and the tab it belongs to. */
  onPick: (action: AddAction, tab: Tab) => void
  onClose: () => void
}) {
  const here = ACTIONS.filter((a) => a.tab === tab)
  const others = ACTIONS.filter((a) => a.tab !== tab)
  const option = ({ action, label, icon, tab: home }: (typeof ACTIONS)[number]) => (
    <li key={action}>
      <button type="button" className="sheet-option" onClick={() => onPick(action, home)}>
        <span className="sheet-icon">
          <Icon name={icon} size={20} />
        </span>
        {label}
      </button>
    </li>
  )

  return (
    <Sheet label="Add" onClose={onClose}>
      <h2>Add</h2>
      <ul className="sheet-options">{(here.length ? here : others).map(option)}</ul>
      {here.length > 0 && (
        <>
          <h3 className="overline">Also</h3>
          <ul className="sheet-options">{others.map(option)}</ul>
        </>
      )}
    </Sheet>
  )
}
