import { useEffect } from 'react'
import { recipeIdeas, type RecipeIdea } from '@shelftotable/core/recipes/ideas'
import type { StockInput } from '@shelftotable/core/recipes/rank'
import { cookableStock } from '@shelftotable/core/recipes/stock'
import type { Style, SuggestError } from '@shelftotable/core/recipes/suggestClient'
import type { ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { CookCards } from './CookCards'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ErrorMessage } from '../ui/ErrorMessage'

const STYLE_LABELS: [Style, string][] = [
  ['quick', 'Quick'],
  ['vegetarian', 'Vegetarian'],
  ['one_pan', 'One pan'],
]

const failureText = (failure: SuggestError) =>
  failure === 'daily_cap'
    ? 'You’ve used all your new recipe ideas for now. Try again tomorrow.'
    : failure === 'signed_out'
      ? 'Sign in again to get new recipe ideas.'
      : 'Couldn’t get new ideas right now. Try again in a moment.'

interface Props {
  ideas: RecipeIdeas
  stock: StockInput
  shoppingList: ShoppingItem[]
  /** Opens an idea to read, edit and save. */
  onOpen: (idea: RecipeIdea) => void
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
  /** Goes to the Household tab, where the setting is. */
  onOpenSetting?: () => void
}

/** New recipes from Claude that use what's in the pantry. Shows nothing when AI isn't available. */
export function NewIdeas({
  ideas,
  stock,
  shoppingList,
  onOpen,
  onAddToList,
  onOpenSetting,
}: Props) {
  const { on, loadSetting, styles, asking, failure, suggestions } = ideas
  useEffect(() => void loadSetting(), [loadSetting])
  if (on === null) return null

  const shown = recipeIdeas(suggestions ?? [], stock)
  const empty = cookableStock(stock.stocked).length === 0
  return (
    <section className="new-ideas" aria-label="New recipe ideas">
      <h3>New recipe ideas</h3>
      {!on && (
        <>
          <p className="hint">
            Claude can write new recipes that use what’s in your pantry. Turn on AI suggestions in
            the Household tab first.
          </p>
          <button type="button" onClick={onOpenSetting}>
            Go to Household
          </button>
        </>
      )}
      {on && (
        <>
          <div className="filters" role="group" aria-label="Style">
            {STYLE_LABELS.map(([style, label]) => (
              <button
                key={style}
                type="button"
                aria-pressed={styles.includes(style)}
                onClick={() => ideas.toggleStyle(style)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="primary suggest"
            disabled={asking || empty}
            onClick={() => void ideas.ask(stock.stocked, stock.units)}
          >
            {suggestions ? 'Suggest something else' : 'Suggest something new'}
          </button>
          {empty && <p className="hint">Add food to the pantry first.</p>}
          {asking && (
            <p role="status" className="hint">
              Claude is writing recipes. This can take up to a minute…
            </p>
          )}
          {failure && <ErrorMessage>{failureText(failure)}</ErrorMessage>}
          {suggestions && shown.length === 0 && !asking && !failure && (
            <p className="hint">No ideas left to show. Ask for something else.</p>
          )}
          {shown.length > 0 && (
            <CookCards
              cards={shown.map((idea) => ({
                id: idea.id,
                title: idea.recipe.title,
                description: idea.description,
                plan: idea,
                meta: `${idea.bigShop ? 'A big shop. ' : ''}Tap to read, edit and save`,
              }))}
              shoppingList={shoppingList}
              onOpen={(id) => {
                const idea = shown.find((i) => i.id === id)
                if (idea) onOpen(idea)
              }}
              onAddToList={onAddToList}
            />
          )}
        </>
      )}
    </section>
  )
}
