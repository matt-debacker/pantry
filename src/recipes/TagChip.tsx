import { Icon } from '../ui/icons'

/** A tag with its remove button, as a list item. */
export function TagChip({ tag, onRemove }: { tag: string; onRemove: () => void }) {
  return (
    <li className="own-tag">
      {tag}
      <button type="button" className="quiet" aria-label={`Remove tag ${tag}`} onClick={onRemove}>
        <Icon name="cross" size={16} />
      </button>
    </li>
  )
}
