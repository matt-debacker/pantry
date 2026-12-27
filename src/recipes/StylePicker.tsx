import { useState, type FormEvent } from 'react'
import { MAX_STYLE_LENGTH } from '@shelftotable/core/recipes/suggestClient'
import { Sheet } from '../ui/Sheet'
import { Icon } from '../ui/icons'
import { MAX_OWN_TAGS } from './ownTags'
import type { RecipeIdeas } from './useRecipeIdeas'

/** What each built-in style sends, and its label. The function's prompt explains the first three. */
const STYLES: [string, string][] = [
  ['quick', 'Quick'],
  ['vegetarian', 'Vegetarian'],
  ['one_pan', 'One pan'],
  ['high protein', 'High protein'],
  ['kid-friendly', 'Kid-friendly'],
  ['soup or stew', 'Soup or stew'],
  ['breakfast', 'Breakfast'],
  ['Mexican', 'Mexican'],
  ['Asian', 'Asian'],
]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

const labelFor = (style: string) => STYLES.find(([known]) => known === style)?.[1] ?? style

/** One row saying which styles new recipe ideas follow. It opens a sheet to change them. */
export function StylePicker({ ideas }: { ideas: RecipeIdeas }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="style-row"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span>Style</span>{' '}
        <span className="style-value">{ideas.styles.map(labelFor).join(', ') || 'Any'}</span>
        <span aria-hidden="true">›</span>
      </button>
      {open && <StyleSheet ideas={ideas} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The built-in styles, and tags the person typed. A tap picks or unpicks one straight away. */
function StyleSheet({ ideas, onClose }: { ideas: RecipeIdeas; onClose: () => void }) {
  const { styles, ownTags } = ideas
  const [text, setText] = useState('')

  function add() {
    const tag = text.trim()
    if (!tag) return
    // Typing one that is already there picks it.
    const known =
      STYLES.find(([style, label]) => same(style, tag) || same(label, tag))?.[0] ??
      ownTags.find((own) => same(own, tag))
    if (!known) ideas.addTag(tag)
    else if (!styles.includes(known)) ideas.toggleStyle(known)
    setText('')
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    add()
  }

  const pill = (style: string) => (
    <button
      type="button"
      aria-pressed={styles.includes(style)}
      onClick={() => ideas.toggleStyle(style)}
    >
      {labelFor(style)}
    </button>
  )

  return (
    <Sheet label="Style" onClose={onClose} closeOn="escape" className="form-sheet style-sheet">
      <h2>Style</h2>
      <p className="hint">Pick any that new ideas should follow.</p>
      <div className="filters" role="group" aria-label="Styles">
        {STYLES.map(([style]) => (
          <span key={style}>{pill(style)}</span>
        ))}
      </div>
      <h3 className="overline">Your tags</h3>
      {ownTags.length > 0 && (
        <div className="filters" role="group" aria-label="Your tags">
          {ownTags.map((tag) => (
            <span key={tag} className="own-tag">
              {pill(tag)}
              <button
                type="button"
                className="quiet"
                aria-label={`Remove tag ${tag}`}
                onClick={() => ideas.removeTag(tag)}
              >
                <Icon name="cross" size={16} />
              </button>
            </span>
          ))}
        </div>
      )}
      {ownTags.length < MAX_OWN_TAGS ? (
        <form className="add-line" onSubmit={submit}>
          <input
            aria-label="Your own tag"
            placeholder="Such as Thai or nut-free"
            maxLength={MAX_STYLE_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" disabled={!text.trim()}>
            Add
          </button>
        </form>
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
