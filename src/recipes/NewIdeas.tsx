import { useEffect } from 'react'
import {
  hiddenTonight,
  markFor,
  type Feedback,
  type FeedbackInput,
} from '@shelftotable/core/recipes/feedback'
import { recipeIdeas, type RecipeIdea } from '@shelftotable/core/recipes/ideas'
import type { StockInput } from '@shelftotable/core/recipes/rank'
import { cookableStock } from '@shelftotable/core/recipes/stock'
import type { SuggestError } from '@shelftotable/core/recipes/suggestClient'
import type { ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { CookCards, type CardFeedback } from './CookCards'
import { TagPicker } from './TagPicker'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ErrorMessage } from '../ui/ErrorMessage'

const failureText = (failure: SuggestError) =>
  failure === 'daily_cap'
    ? 'Your household has used all its AI requests for now. Try again tomorrow.'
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
  /** Feedback given so far, newest first. */
  feedback: Feedback[]
  /** The sheet's actions for one idea. */
  feedbackFor: (
    target: Pick<FeedbackInput, 'recipeId' | 'title' | 'suggestionLogId' | 'context'>,
  ) => CardFeedback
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
  feedback,
  feedbackFor,
}: Props) {
  const { on, loadSetting, asking, failure, suggestions } = ideas
  useEffect(() => void loadSetting(), [loadSetting])
  if (on === null) return null

  const shown = recipeIdeas(suggestions ?? [], stock).filter(
    (idea) => !hiddenTonight(feedback, { recipeId: null, title: idea.recipe.title }),
  )
  const empty = cookableStock(stock.stocked).length === 0
  return (
    <section className="new-ideas" aria-label="New recipe ideas">
      <h3>New recipe ideas</h3>
      {!on && (
        <>
          <p className="hint">
            Claude can write new recipes that use what’s in your pantry. Turn on AI in the Household
            tab first.
          </p>
          <button type="button" onClick={onOpenSetting}>
            Go to Household
          </button>
        </>
      )}
      {on && (
        <>
          <TagPicker ideas={ideas} />
          <button
            type="button"
            className="primary suggest"
            disabled={asking || empty}
            onClick={() => void ideas.ask(stock.stocked, stock.units, feedback)}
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
                meta: idea.bigShop ? 'A big shop' : undefined,
                feedback: {
                  ...feedbackFor({
                    recipeId: null,
                    title: idea.recipe.title,
                    suggestionLogId: idea.callId,
                    context: { recipe: idea.recipe, request: idea.request },
                  }),
                  mark: markFor(feedback, { recipeId: null, title: idea.recipe.title }),
                },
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
