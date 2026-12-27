import { useState } from 'react'
import { MAX_STYLE_LENGTH } from '@shelftotable/core/recipes/suggestClient'
import { AddLine } from '../ui/AddLine'
import { Sheet } from '../ui/Sheet'
import { Icon } from '../ui/icons'
import { MAX_OWN_TAGS } from './ownTags'
import type { RecipeIdeas } from './useRecipeIdeas'

/** One row saying which tags new recipe ideas follow. It opens a sheet to change them. */
export function TagPicker({ ideas }: { ideas: RecipeIdeas }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="tag-row"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span>Tags</span> <span className="tag-value">{ideas.tags.join(', ') || 'None'}</span>
        <span aria-hidden="true">›</span>
      </button>
      {open && <TagSheet ideas={ideas} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The tags the person typed. Every one applies until it is removed. */
function TagSheet({ ideas, onClose }: { ideas: RecipeIdeas; onClose: () => void }) {
  const { tags } = ideas
  const [text, setText] = useState('')

  function add() {
    const tag = text.trim()
    if (!tag) return
    // One that is already there isn't added again.
    if (!tags.some((own) => own.toLowerCase() === tag.toLowerCase())) ideas.addTag(tag)
    setText('')
  }

  return (
    <Sheet label="Tags" onClose={onClose} closeOn="escape" className="form-sheet tag-sheet">
      <h2>Tags</h2>
      <p className="hint">
        A cuisine, a diet or anything else about the dish. New ideas follow every tag here.
      </p>
      {tags.length > 0 && (
        <ul className="filters" aria-label="Your tags">
          {tags.map((tag) => (
            <li key={tag} className="own-tag">
              {tag}
              <button
                type="button"
                className="quiet"
                aria-label={`Remove tag ${tag}`}
                onClick={() => ideas.removeTag(tag)}
              >
                <Icon name="cross" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tags.length < MAX_OWN_TAGS ? (
        <AddLine
          label="Your own tag"
          placeholder="Such as quick or Thai"
          maxLength={MAX_STYLE_LENGTH}
          value={text}
          onChange={setText}
          onAdd={add}
        />
      ) : (
        <p className="hint">Remove one of your tags to add another.</p>
      )}
      <div className="sheet-footer">
        <button
          type="button"
          className="primary"
          onClick={() => {
            // A tag typed but not added yet still counts.
            add()
            onClose()
          }}
        >
          Done
        </button>
      </div>
    </Sheet>
  )
}
