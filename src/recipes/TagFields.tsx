import { useRef } from 'react'
import { addedTags, MAX_RECIPE_TAGS, MAX_TAG_LENGTH, tagKey } from '@shelftotable/core/recipes/tags'
import { Icon } from '../ui/icons'
import { TagChip } from './TagChip'

/** The Tags part of the recipe form. */
export function TagFields({
  tags,
  known,
  text,
  onText,
  onChange,
}: {
  tags: string[]
  /** The tags on the household's other recipes. */
  known: string[]
  /** What is typed in the tag box. */
  text: string
  onText: (text: string) => void
  onChange: (tags: string[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const full = tags.length >= MAX_RECIPE_TAGS
  const own = new Set(tags.map(tagKey))
  const unused = known.filter((tag) => !own.has(tagKey(tag)))

  function add() {
    onChange(addedTags(tags, text, known))
    onText('')
    // The iPhone keyboard stays open for the next one.
    input.current?.focus()
  }

  return (
    <fieldset className="tag-fields">
      <legend>Tags</legend>
      {tags.length > 0 && (
        <ul className="filters" aria-label="This recipe’s tags">
          {tags.map((tag) => (
            <TagChip key={tag} tag={tag} onRemove={() => onChange(tags.filter((t) => t !== tag))} />
          ))}
        </ul>
      )}
      {full ? (
        <p className="hint">Remove a tag to add another.</p>
      ) : (
        <>
          {/* Not an AddLine, which is a form and can't go inside this one. */}
          <div
            className="add-line"
            onMouseDown={(event) => {
              if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
            }}
          >
            <input
              ref={input}
              aria-label="Tag"
              placeholder="Such as vegan or Thai"
              maxLength={MAX_TAG_LENGTH}
              enterKeyHint="done"
              value={text}
              onChange={(event) => onText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                // Enter adds the tag rather than saving the recipe.
                event.preventDefault()
                if (text.trim()) add()
              }}
            />
            <button type="button" aria-label="Add tag" disabled={!text.trim()} onClick={add}>
              Add
            </button>
          </div>
          {unused.length > 0 && (
            <div role="group" aria-label="Used before">
              <p className="used-label">Used before</p>
              <div className="filters">
                {unused.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    aria-label={`Add tag ${tag}`}
                    onClick={() => onChange(addedTags(tags, tag, known))}
                  >
                    <Icon name="plus" size={16} />
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </fieldset>
  )
}
