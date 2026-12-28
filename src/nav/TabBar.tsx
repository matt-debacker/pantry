import { Icon, type IconName } from '../ui/icons'
import { useHeightAboveKeyboard } from '../ui/useCoveredHeight'

export type Tab = 'pantry' | 'recipes' | 'shopping' | 'household'

const TABS: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'pantry', label: 'Pantry', icon: 'jar' },
  { tab: 'recipes', label: 'Recipes', icon: 'book' },
  { tab: 'shopping', label: 'Shopping', icon: 'cart' },
  { tab: 'household', label: 'Household', icon: 'home' },
]

/**
 * The bottom bar: Pantry and Recipes, the Add button in the middle, then Shopping and Household.
 * It is hidden while the on-screen keyboard is open.
 */
export function TabBar({
  current,
  tabs,
  onSelect,
  onAdd,
}: {
  current: Tab
  /** The tabs to show; Household only appears for a signed-in household. */
  tabs: Tab[]
  onSelect: (tab: Tab) => void
  onAdd: () => void
}) {
  const keyboardOpen = useHeightAboveKeyboard() > 0
  const shown = TABS.filter((t) => tabs.includes(t.tab))
  // The Add button sits in the middle however many tabs there are.
  const half = Math.ceil(shown.length / 2)
  const button = ({ tab, label, icon }: (typeof TABS)[number]) => (
    <button
      key={tab}
      type="button"
      className="tab"
      aria-current={tab === current ? 'page' : undefined}
      onClick={() => onSelect(tab)}
    >
      <Icon name={icon} />
      {label}
    </button>
  )
  return (
    <nav className={keyboardOpen ? 'tab-bar keyboard-open' : 'tab-bar'} aria-label="Sections">
      {shown.slice(0, half).map(button)}
      <button type="button" className="tab-add" aria-label="Add" onClick={onAdd}>
        <Icon name="plus" />
      </button>
      {shown.slice(half).map(button)}
    </nav>
  )
}
