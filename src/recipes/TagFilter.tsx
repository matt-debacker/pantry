import { useRef, useState } from 'react'
import { tagKey, type TagCount } from '@shelftotable/core/recipes/tags'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/Sheet'

/** Opens the choice of tags to narrow the recipe list to, and shows how many are on. */
export function TagFilterButton({
  tags,
  picked,
  onChange,
}: {
  tags: TagCount[]
  picked: string[]
  onChange: (picked: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const on = picked.length > 0
  const keys = new Set(picked.map(tagKey))
  return (
    <>
      <button
        type="button"
        className={on ? 'filter-button on' : 'filter-button'}
        aria-haspopup="dialog"
        aria-label={on ? `Filter, ${picked.length} on: ${picked.join(', ')}` : undefined}
        onClick={() => setOpen(true)}
      >
        <Icon name="filter" size={20} />
        Filter
        {on && <span className="filter-count">{picked.length}</span>}
      </button>
      {/* Every pick applies straight away, so any way of closing the sheet keeps it. */}
      {open && (
        <Sheet
          label="Filter by tag"
          onClose={() => setOpen(false)}
          className="form-sheet filter-sheet tag-filter-sheet"
        >
          <div className="section-bar">
            <h2 ref={heading} tabIndex={-1}>
              Filter by tag
            </h2>
            {on && (
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  onChange([])
                  // This button is about to go, and focus should stay in the sheet.
                  heading.current?.focus()
                }}
              >
                Clear filter
              </button>
            )}
          </div>
          <p className="hint">Shows recipes that have every tag you pick.</p>
          <div className="filters">
            {tags.map(({ tag, count }) => {
              const pressed = keys.has(tagKey(tag))
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() =>
                    onChange(pressed ? picked.filter((t) => t !== tag) : [...picked, tag])
                  }
                >
                  {tag} <span className="tag-count">{count}</span>
                </button>
              )
            })}
          </div>
          <div className="sheet-footer">
            <button type="button" className="primary wide" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}

/** The picked tags above the list, each removable, with how many recipes are left. */
export function TagFilterChips({
  picked,
  count,
  onChange,
}: {
  picked: string[]
  count: number
  onChange: (picked: string[]) => void
}) {
  return (
    <div className="picked-tags">
      {picked.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-label={`Remove filter ${tag}`}
          onClick={() => onChange(picked.filter((t) => t !== tag))}
        >
          {tag}
          <Icon name="cross" size={16} />
        </button>
      ))}
      <span role="status">{count === 1 ? '1 recipe' : `${count} recipes`}</span>
    </div>
  )
}
