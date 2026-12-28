import { feedbackNote, markFor, type Feedback } from '@shelftotable/core/recipes/feedback'
import { cookSummary } from '@shelftotable/core/recipes/format'
import { recipeTier } from '@shelftotable/core/recipes/tiers'
import type { RankedRecipe } from '@shelftotable/core/recipes/rank'
import type { Cook, ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { CookCards, type CardFeedback } from './CookCards'

interface Props {
  /** Best first. */
  ranked: RankedRecipe[]
  cooksByRecipe: Map<string, Cook[]>
  shoppingList: ShoppingItem[]
  onOpen: (recipeId: string) => void
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
  feedback: Feedback[]
  /** The sheet's actions for one recipe. */
  feedbackFor: (recipeId: string, title: string) => CardFeedback
}

/** Saved recipes to cook now, best first, each with why and a button for what's missing. */
export function WhatToCook({ ranked, cooksByRecipe, feedback, feedbackFor, ...rest }: Props) {
  if (ranked.length === 0) {
    return (
      <p className="hint">
        Nothing in your recipes is close with what’s in stock. Add more to the pantry or save more
        recipes.
      </p>
    )
  }
  return (
    <CookCards
      {...rest}
      cards={ranked.map((entry) => {
        const cooks = cooksByRecipe.get(entry.recipe.id) ?? []
        const { id, title } = entry.recipe
        const mark = markFor(feedback, { recipeId: id, title })
        return {
          feedback: { ...feedbackFor(id, title), mark },
          id: entry.recipe.id,
          title: entry.recipe.title,
          tier: recipeTier(cooks),
          plan: entry,
          meta: [cookSummary(cooks), feedbackNote(mark)].filter(Boolean).join(' · '),
        }
      })}
    />
  )
}
