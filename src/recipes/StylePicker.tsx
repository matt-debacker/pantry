import { useState, type FormEvent } from 'react'
import { MAX_STYLE_LENGTH } from '@shelftotable/core/recipes/suggestClient'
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

/** Styles for new recipe ideas: the built-in ones, and tags the person typed. */
export function StylePicker({ ideas }: { ideas: RecipeIdeas }) {
  const { styles, ownTags } = ideas
  const [text, setText] = useState('')

  function add(event: FormEvent) {
    event.preventDefault()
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

  const pill = (style: string, label: string) => (
    <button
      type="button"
      aria-pressed={styles.includes(style)}
      onClick={() => ideas.toggleStyle(style)}
    >
      {label}
    </button>
  )

  return (
    <>
      <div className="filters" role="group" aria-label="Style">
        {STYLES.map(([style, label]) => (
          <span key={style}>{pill(style, label)}</span>
        ))}
        {ownTags.map((tag) => (
          <span key={tag} className="own-tag">
            {pill(tag, tag)}
            <button
              type="button"
              className="quiet"
              aria-label={`Remove tag ${tag}`}
              onClick={() => ideas.removeTag(tag)}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {ownTags.length < MAX_OWN_TAGS ? (
        <form className="add-line" onSubmit={add}>
          <input
            aria-label="Your own tag"
            placeholder="Add your own, such as Thai"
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
    </>
  )
}
