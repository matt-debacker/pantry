import { useEffect, useState, type FormEvent } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { amountToSave } from '@shelftotable/core/recipes/format'
import { splitCombined } from '@shelftotable/core/recipes/parseIngredient'
import { addedTags, cleanTags } from '@shelftotable/core/recipes/tags'
import type { Recipe, RecipeInput } from '@shelftotable/core/recipes/types'
import { ErrorMessage } from '../ui/ErrorMessage'
import {
  addSection,
  editSection,
  isBlank,
  removeSection,
  sectionDrafts,
  type SectionDraft,
} from './ingredientDrafts'
import { IngredientFields } from './IngredientFields'
import { PhotoViewer } from './PhotoViewer'
import { SectionSheet } from './SectionSheet'
import { TagFields } from './TagFields'
import { useOneAtATime } from '../ui/useOneAtATime'

/**
 * What would be lost by closing the form: typing in a blank new recipe ('new') or in one that
 * started filled in ('changed'), or a recipe read from a link or photo that isn't saved yet ('imported').
 */
export type UnsavedRecipe = 'new' | 'changed' | 'imported'

interface Props {
  units: Unit[]
  /** The recipe being edited; leave out to add a new one. */
  initial?: Recipe
  /** A recipe read from a link or photo, to check and save as a new one. */
  imported?: RecipeInput
  /** A recipe Claude wrote, to check and save as a new one. */
  idea?: RecipeInput
  /** The tags on the household's other recipes, offered again. */
  knownTags?: string[]
  onSubmit: (input: RecipeInput) => void | Promise<void>
  /** Why the last save or delete failed. */
  saveError: string | null
  onCancel: () => void
  onDelete?: () => void
  /** Told when there starts or stops being something to lose; null when there's nothing. */
  onUnsaved?: (unsaved: UnsavedRecipe | null) => void
}

/** The rows to save, each with the name of its section. Empty sections have none. */
const filledRows = (sections: SectionDraft[]) =>
  sections.flatMap(({ name, rows }) =>
    rows.filter((row) => !isBlank(row)).map((row) => ({ ...row, section: name })),
  )

/** The form's contents as text, to tell whether anything was changed. */
const contents = (title: string, tags: string[], sections: SectionDraft[], steps: string) =>
  JSON.stringify([title, tags, filledRows(sections).map(({ key: _key, ...row }) => row), steps])

export function RecipeForm({
  units,
  initial,
  imported,
  idea,
  knownTags = [],
  onSubmit,
  saveError,
  onCancel,
  onDelete,
  onUnsaved,
}: Props) {
  const start = initial ?? imported ?? idea
  const [title, setTitle] = useState(start?.title ?? '')
  const [startTags] = useState(() => cleanTags(start?.tags ?? []))
  const [tags, setTags] = useState(startTags)
  // Typed in the tag box and not added yet.
  const [tagText, setTagText] = useState('')
  const [sections, setSections] = useState(() => sectionDrafts(start?.ingredients))
  // The section sheet: open to add one, or to edit the one with this key.
  const [sheet, setSheet] = useState<'new' | number | null>(null)
  const [steps, setSteps] = useState(start?.steps.join('\n') ?? '')
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState(false)
  const { busy: saving, run } = useOneAtATime()

  const now = contents(title, [...tags, tagText.trim()], sections, steps)
  const [before] = useState(now)
  const unsaved = now !== before ? (start ? 'changed' : 'new') : imported ? 'imported' : null
  useEffect(() => {
    onUnsaved?.(unsaved)
    return () => onUnsaved?.(null)
  }, [onUnsaved, unsaved])

  const editing = sections.find((section) => section.key === sheet)
  function closeSheetWith(next: SectionDraft[]) {
    setSections(next)
    setSheet(null)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return setError('Enter a title.')
    // A row with only an amount, unit or note is missing its name, not empty.
    const unnamed = sections
      .flatMap((section) => section.rows)
      .findIndex((row) => !isBlank(row) && !row.name.trim())
    if (unnamed !== -1) return setError(`Enter a name for ingredient ${unnamed + 1}, or remove it.`)
    const filled = filledRows(sections)
    for (const row of filled) {
      if (Number.isNaN(amountToSave(row.amount)))
        return setError(`Enter an amount above 0 for ${row.name.trim()}, or leave it empty.`)
      if (row.unit && !row.amount.trim())
        return setError(`Enter an amount for ${row.name.trim()}, or clear its unit.`)
    }
    setError(null)
    // A tag typed but not added yet still counts.
    const finalTags = addedTags(tags, tagText, knownTags)
    const tagsChanged = JSON.stringify(finalTags) !== JSON.stringify(startTags)
    await run(async () =>
      onSubmit({
        title,
        tags: tagsChanged ? finalTags : undefined,
        steps: steps.split('\n'),
        // Split now rather than when shown, so an older app that saves it again keeps the section.
        ingredients: splitCombined(
          filled.map((row) => ({
            name: row.name,
            amount: amountToSave(row.amount),
            unit: row.unit || null,
            note: row.note || null,
            section: row.section,
          })),
          units,
        ),
        sourceUrl: imported?.sourceUrl,
        photo: imported?.photo,
        source: idea ? 'ai' : undefined,
      }),
    )
  }

  const heading = initial
    ? `Edit ${initial.title}`
    : imported
      ? 'Check the imported recipe'
      : idea
        ? 'Check the new recipe'
        : 'New recipe'

  return (
    <>
      <form className="item-form recipe-form" onSubmit={submit} aria-label={heading} noValidate>
        <h2>{heading}</h2>
        {imported?.photo && (
          <>
            <button type="button" className="photo-card" onClick={() => setViewing(true)}>
              <img src={imported.photo} alt="" />
              <span>
                <span className="photo-card-title">View photo</span>
                <span className="hint">Compare the amounts and steps with it before you save.</span>
              </span>
            </button>
            <p className="hint">
              Cups and ounces are changed to metric, so those amounts won’t match the photo.
            </p>
          </>
        )}
        {imported && !imported.photo && (
          <p className="hint">
            Check the amounts and units. A line the app couldn't split is kept whole in its name.
          </p>
        )}
        {idea && (
          <p className="hint">
            Claude wrote this recipe and nobody has tested it. Check the ingredients for allergies,
            and the amounts and cooking times, before you save it.
          </p>
        )}
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        </label>

        <TagFields
          tags={tags}
          known={knownTags}
          text={tagText}
          onText={setTagText}
          onChange={setTags}
        />

        <IngredientFields
          sections={sections}
          units={units}
          onChange={setSections}
          onAddSection={() => setSheet('new')}
          onEditSection={setSheet}
        />

        <label>
          Steps, one per line
          <textarea rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} />
        </label>

        <ErrorMessage>{error ?? saveError}</ErrorMessage>
        <div className="actions">
          <button type="submit" className="primary" disabled={saving}>
            Save recipe
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          {onDelete && (
            <button type="button" className="danger" onClick={onDelete}>
              Delete recipe
            </button>
          )}
        </div>
        {viewing && imported?.photo && (
          <PhotoViewer
            title={title.trim() || 'Recipe photo'}
            src={imported.photo}
            onClose={() => setViewing(false)}
          />
        )}
      </form>
      {/* Outside the form, as it has one of its own. */}
      {(sheet === 'new' || editing) && (
        <SectionSheet
          sections={sections}
          units={units}
          editing={editing}
          onSave={(name, picked) =>
            closeSheetWith(
              editing
                ? editSection(sections, editing.key, name, picked)
                : addSection(sections, name, picked),
            )
          }
          onRemove={editing && (() => closeSheetWith(removeSection(sections, editing.key)))}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  )
}
