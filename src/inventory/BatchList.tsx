import { useEffect, useMemo, useState } from 'react'
import { describeExpiry, expiryStatus, shortExpiry } from '@shelftotable/core/inventory/dates'
import { Icon } from '../ui/icons'
import { LOCATION_ICONS } from './locationIcons'
import { BatchRow } from './BatchRow'
import {
  availableCategories,
  DEFAULT_FILTERS,
  groupByProduct,
  loadFilters,
  loadUseSoonOpen,
  locationCounts,
  matchesQuery,
  rowAmount,
  saveFilters,
  saveUseSoonOpen,
  sortRows,
  toSections,
  urgentRows,
  urgentSummary,
  type Filters,
  type SortKey,
} from './pantryView'
import {
  LOCATION_LABELS,
  LOCATIONS,
  type StockedBatch,
  type Unit,
} from '@shelftotable/core/inventory/types'

type Item = StockedBatch

interface Props {
  items: Item[]
  /** The search text. */
  query: string
  onQuery: (query: string) => void
  units: Unit[]
  /** Category code to label, in the seeded order. */
  categoryLabels: Record<string, string>
  onEdit: (item: Item) => void
  onUseSome: (item: Item, amount: number) => void
  onUseUp: (item: Item) => void
  onDelete: (item: Item) => void
}

export function BatchList({
  items,
  query,
  onQuery,
  units,
  categoryLabels,
  onEdit,
  onUseSome,
  onUseUp,
  onDelete,
}: Props) {
  const [filters, setFilters] = useState<Filters>(loadFilters)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [soonOpen, setSoonOpen] = useState(loadUseSoonOpen)
  // Bumped by the Use soon strip so tapping an already-open product still scrolls to it.
  const [scrollTick, setScrollTick] = useState(0)
  useEffect(() => saveFilters(filters), [filters])
  useEffect(() => saveUseSoonOpen(soonOpen), [soonOpen])
  // Bring a newly opened row into view, e.g. after tapping a Use soon entry far above it.
  useEffect(() => {
    if (expanded) document.getElementById(`row-${expanded}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [expanded, scrollTick])

  const soon = useMemo(() => urgentRows(items), [items])
  const labelOf = (code: string) => categoryLabels[code] ?? code
  const counts = useMemo(() => locationCounts(items), [items])
  const categories = useMemo(() => {
    const present = new Set(availableCategories(items, filters.location))
    const order = Object.keys(categoryLabels)
    return [
      ...order.filter((c) => present.has(c)),
      ...[...present].filter((c) => !order.includes(c)),
    ]
  }, [items, filters.location, categoryLabels])
  // A saved category may not exist in this location; then nothing is narrowed.
  const category = categories.includes(filters.category) ? filters.category : 'all'

  const sections = useMemo(() => {
    const shown = items.filter(
      (item) =>
        (filters.location === 'all' || item.location === filters.location) &&
        (category === 'all' || item.product.category === category) &&
        matchesQuery(item, query),
    )
    return toSections(sortRows(groupByProduct(shown), filters.sort), Object.keys(categoryLabels))
  }, [items, filters.location, filters.sort, category, query, categoryLabels])

  const update = (change: Partial<Filters>) =>
    setFilters((prev) => ({ ...prev, category, ...change }))
  const filtered = filters.location !== 'all' || category !== 'all' || query.trim() !== ''

  return (
    <section aria-label="Inventory">
      <div className="search">
        <Icon name="search" size={20} />
        <input
          type="search"
          placeholder="Search items"
          aria-label="Search items"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </div>

      {soon.length > 0 && (
        <section className="use-soon" aria-label="Use soon">
          <h3>
            <button
              type="button"
              className="row-toggle"
              aria-expanded={soonOpen}
              onClick={() => setSoonOpen(!soonOpen)}
            >
              <span className="soon-icon">
                <Icon name="clock" size={22} />
              </span>
              <span>
                Use soon <span className="soon-summary">· {urgentSummary(soon)}</span>
              </span>
              <span className="chevron">
                <Icon name="chevronDown" size={20} />
              </span>
            </button>
          </h3>
          {soonOpen && (
            <ul>
              {soon.map((row) => (
                <li key={row.productId}>
                  <button
                    type="button"
                    onClick={() => {
                      // Show the product even when a filter or search would hide it.
                      onQuery('')
                      setFilters((prev) => ({ ...prev, location: 'all', category: 'all' }))
                      setExpanded(row.productId)
                      setScrollTick((t) => t + 1)
                    }}
                  >
                    <span className="qty">{row.name}</span>
                    <span className="meta">
                      {row.locations.map((l) => LOCATION_LABELS[l]).join(', ')}
                    </span>
                    <span className={`badge expiry-${expiryStatus(row.soonest)}`}>
                      {describeExpiry(row.soonest)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="filters" role="group" aria-label="Filter by location">
        {(['all', ...LOCATIONS] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={filters.location === l}
            onClick={() => update({ location: l })}
          >
            {l === 'all' ? 'All' : LOCATION_LABELS[l]} <span className="count">{counts[l]}</span>
          </button>
        ))}
      </div>

      {categories.length > 1 && (
        <div className="filters chips" role="group" aria-label="Filter by category">
          {['all', ...categories].map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => update({ category: c })}
            >
              {c === 'all' ? 'All' : labelOf(c)}
            </button>
          ))}
        </div>
      )}

      <label className="sort">
        Sort by
        <select value={filters.sort} onChange={(e) => update({ sort: e.target.value as SortKey })}>
          <option value="expiry">Soonest expiry</option>
          <option value="name">Name</option>
        </select>
      </label>

      {sections.length === 0 ? (
        <div className="empty">
          <p>
            {items.length === 0
              ? 'Nothing here yet. Tap + to scan a barcode or add your first item.'
              : 'No items match.'}
          </p>
          {items.length > 0 && filtered && (
            <button
              type="button"
              onClick={() => {
                onQuery('')
                setFilters({ ...DEFAULT_FILTERS, sort: filters.sort })
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        sections.map((section) => (
          <section
            key={section.category}
            className="category"
            aria-label={labelOf(section.category)}
          >
            <h3 className="overline">
              {labelOf(section.category)} · {section.rows.length}
            </h3>
            <ul className="groups">
              {section.rows.map((row) => {
                const open = expanded === row.productId
                const status = expiryStatus(row.soonest)
                return (
                  <li
                    key={row.productId}
                    id={`row-${row.productId}`}
                    className={open ? 'group open' : 'group'}
                  >
                    <div className="row-head">
                      <span className={`tile tile-${row.locations[0]}`}>
                        <Icon name={LOCATION_ICONS[row.locations[0]]} size={22} />
                      </span>
                      <div className="row-main">
                        <h4>
                          <button
                            type="button"
                            className="row-toggle"
                            aria-expanded={open}
                            onClick={() => setExpanded(open ? null : row.productId)}
                          >
                            {row.name}
                          </button>
                        </h4>
                        <div className="row-meta">
                          {(filters.location === 'all' || row.locations.length > 1) && (
                            <span className="meta">
                              {row.locations.map((l) => LOCATION_LABELS[l]).join(', ')}
                            </span>
                          )}
                          {row.batches.length > 1 && (
                            <span className="meta">{row.batches.length} batches</span>
                          )}
                          {row.soonest && (
                            <span className={status === 'ok' ? 'meta' : `badge expiry-${status}`}>
                              {shortExpiry(row.soonest)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="qty">{rowAmount(row, units)}</span>
                    </div>
                    {open && (
                      <ul className="batches">
                        {row.batches.map((item) => (
                          <BatchRow
                            key={item.id}
                            item={item}
                            // Every batch, as "Used some" also draws on ones the filters hide.
                            stock={items}
                            units={units}
                            categoryLabel={labelOf(item.product.category)}
                            onEdit={onEdit}
                            onUseSome={onUseSome}
                            onUseUp={onUseUp}
                            onDelete={onDelete}
                          />
                        ))}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </section>
  )
}
