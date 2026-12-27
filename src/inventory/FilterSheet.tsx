import { useRef, useState } from 'react'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import type { Filters, SortKey } from './pantryView'

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'expiry', label: 'Soonest expiry' },
  { key: 'name', label: 'Name' },
]

interface Props {
  /** Category codes in stock in the chosen location, in the order to list them. */
  categories: string[]
  labelOf: (code: string) => string
  /** The category that narrows the list, or 'all'. */
  category: string
  sort: SortKey
  onChange: (change: Partial<Filters>) => void
}

/** Opens the category and sort choices, and shows when a category narrows the list. */
export function FilterButton(props: Props) {
  const [open, setOpen] = useState(false)
  const { category, labelOf } = props
  const on = category !== 'all'
  return (
    <>
      <button
        type="button"
        className={on ? 'filter-button on' : 'filter-button'}
        aria-haspopup="dialog"
        aria-label={on ? `Filter, 1 on: ${labelOf(category)}` : undefined}
        onClick={() => setOpen(true)}
      >
        <Icon name="filter" size={20} />
        Filter
        {on && <span className="filter-count">1</span>}
      </button>
      {open && <FilterSheet {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Every choice applies straight away, so any way of closing the sheet keeps it. */
function FilterSheet({
  categories,
  labelOf,
  category,
  sort,
  onChange,
  onClose,
}: Props & { onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const on = category !== 'all'
  return (
    <Sheet label="Filter and sort" onClose={onClose} className="form-sheet filter-sheet">
      <div className="section-bar">
        <h2 ref={heading} tabIndex={-1}>
          Filter and sort
        </h2>
        {on && (
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onChange({ category: 'all' })
              // This button is about to go, and focus should stay in the sheet.
              heading.current?.focus()
            }}
          >
            Clear filter
          </button>
        )}
      </div>

      {/* One category leaves nothing to narrow, but one that is on still shows. */}
      {(categories.length > 1 || on) && (
        <fieldset>
          <legend>Category</legend>
          <div className="filters">
            {['all', ...categories].map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => onChange({ category: c })}
              >
                {c === 'all' ? 'All' : labelOf(c)}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="segmented">
        <legend>Sort by</legend>
        <div className="segmented-track">
          {SORTS.map(({ key, label }) => (
            <label key={key}>
              <input
                type="radio"
                name="pantry-sort"
                value={key}
                checked={sort === key}
                onChange={() => onChange({ sort: key })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="sheet-footer">
        <button type="button" className="primary wide" onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  )
}
