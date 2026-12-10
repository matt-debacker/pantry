import { Icon, type IconName } from '../ui/icons'

export type Tab = 'pantry' | 'recipes' | 'household'

const TABS: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'pantry', label: 'Pantry', icon: 'jar' },
  { tab: 'recipes', label: 'Recipes', icon: 'book' },
  { tab: 'household', label: 'Household', icon: 'home' },
]

/** The bottom bar: Pantry, Recipes and Household. Shopping joins once the list (#13) exists. */
export function TabBar({
  current,
  tabs,
  onSelect,
}: {
  current: Tab
  /** The tabs to show; Household only appears for a signed-in household. */
  tabs: Tab[]
  onSelect: (tab: Tab) => void
}) {
  const shown = TABS.filter((t) => tabs.includes(t.tab))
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
    <nav className="tab-bar" aria-label="Sections">
      {shown.map(button)}
    </nav>
  )
}
