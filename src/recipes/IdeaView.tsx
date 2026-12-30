import { useMemo, useState } from 'react'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import type { RecipeIdea } from '@shelftotable/core/recipes/ideas'
import { stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import { allOfIngredient, checkRecipe } from '@shelftotable/core/recipes/matching'
import type {
  IngredientMatch,
  Recipe,
  ShoppingItem,
  ShoppingItemInput,
} from '@shelftotable/core/recipes/types'
import { addedText, notYetListed } from '@shelftotable/core/shopping/lines'
import { Icon } from '../ui/icons'
import { useOneAtATime } from '../ui/useOneAtATime'
import type { CardFeedback } from './CookCards'
import { FeedbackSheet } from './FeedbackSheet'
import { UNTESTED_NOTE } from './ideaTarget'
import { IngredientStockList } from './IngredientStockList'

interface Props {
  idea: RecipeIdea
  units: Unit[]
  batches: StockedBatch[]
  matches: IngredientMatch[]
  staples: string[]
  shoppingList: ShoppingItem[]
  onBack: () => void
  /** Opens the idea in the recipe form. */
  onEdit: () => void
  /** Saves the idea, given what may have been listed for it beyond what's missing. */
  onSave: (listed: ShoppingItemInput[]) => Promise<void>
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
  feedback: CardFeedback
}

/** A recipe Claude wrote, laid out to read and decide on. Nothing is saved until asked. */
export function IdeaView({ idea, units, batches, matches, staples, ...props }: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const { busy, run } = useOneAtATime()
  const { busy: saving, run: runSave } = useOneAtATime()

  const recipe: Recipe = useMemo(
    () => ({ ...idea.recipe, id: idea.id, sourceUrl: null, createdAt: '', updatedAt: '' }),
    [idea],
  )
  const stock = checkRecipe(recipe, batches, units, matches, staples)
  const summary = stockSummary(stock)

  // Not saved yet, so there is no recipe for the shopping list to point at.
  const unlinked = (items: ShoppingItemInput[]) =>
    items.map((item) => ({ ...item, recipeId: null }))
  const isListed = (items: ShoppingItemInput[]) =>
    items.length > 0 && notYetListed(unlinked(items), props.shoppingList).length === 0
  const missingListed = isListed(idea.toBuy)

  /** Adds the items unless an add is already running; resolves to how many, or null. */
  async function addItems(items: ShoppingItemInput[]) {
    return (await run(() => props.onAddToList(unlinked(items)))) ?? null
  }
  async function addMissing() {
    const added = await addItems(idea.toBuy)
    if (added !== null) setStatus(addedText(added))
  }
  const similar = stock.flatMap((s) =>
    s.status === 'similar' ? allOfIngredient(recipe, s.ingredient.name) : [],
  )

  return (
    <article className="recipe-view" aria-label={recipe.title}>
      <div className={`recipe-band tint-${tintFor(recipe.id)}`} aria-hidden="true" />
      <div className="detail-bar">
        <button
          type="button"
          className="icon-button"
          aria-label="Back to What can I cook?"
          onClick={props.onBack}
        >
          <Icon name="back" size={20} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Edit recipe"
          onClick={props.onEdit}
        >
          <Icon name="edit" size={20} />
        </button>
      </div>
      <h2 className="recipe-name">{recipe.title}</h2>
      {idea.description && <p className="idea-description">{idea.description}</p>}
      {summary && (
        <p className="recipe-meta">
          <span className={`badge tone-${summary.tone}`}>{summary.text}</span>
        </p>
      )}
      <p role="note" className="idea-note">
        {UNTESTED_NOTE}
      </p>

      <h3>Ingredients</h3>
      <IngredientStockList
        recipe={recipe}
        stock={stock}
        units={units}
        isListed={isListed}
        busy={busy}
        onAdd={(items) => void addItems(items)}
      />
      <button
        type="button"
        className="primary idea-save"
        disabled={saving || busy}
        onClick={() => void runSave(() => props.onSave(unlinked(similar)))}
      >
        Save recipe
      </button>
      <div className="actions recipe-actions idea-actions">
        <button
          type="button"
          disabled={busy || missingListed || idea.toBuy.length === 0}
          onClick={() => void addMissing()}
        >
          {missingListed ? 'On the shopping list' : 'Add missing to list'}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setFeedbackOpen(true)}>
          <Icon name="more" size={18} />
          Feedback
        </button>
      </div>
      {status && missingListed && <p role="status">{status}</p>}

      {idea.recipe.steps.length > 0 && (
        <>
          <h3>Steps</h3>
          <ol className="steps">
            {idea.recipe.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </>
      )}

      {feedbackOpen && (
        <FeedbackSheet
          title={recipe.title}
          {...props.feedback}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </article>
  )
}
