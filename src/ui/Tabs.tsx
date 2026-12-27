import type { KeyboardEvent } from 'react'

/** A full-width switch between a screen's views. The arrow keys move between the tabs. */
export function Tabs<Id extends string>({
  name,
  label,
  tabs,
  selected,
  onSelect,
}: {
  /** Unique on the page: ties the tabs to their panel. */
  name: string
  label: string
  tabs: { id: Id; label: string }[]
  selected: Id
  onSelect: (id: Id) => void
}) {
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    const from = tabs.findIndex((tab) => tab.id === selected)
    const to = (from + step + tabs.length) % tabs.length
    onSelect(tabs[to].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to].focus()
  }
  return (
    <div role="tablist" aria-label={label} className="tabs" onKeyDown={move}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${name}-tab-${tab.id}`}
          aria-controls={`${name}-panel`}
          aria-selected={tab.id === selected}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
