import { cookSummary } from '@shelftotable/core/recipes/format'
import { recipeTier } from '@shelftotable/core/recipes/tiers'
import type { RankedRecipe } from '@shelftotable/core/recipes/rank'
import type { Cook, ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { CookCards } from './CookCards'

interface Props {
  /** Best first. */
  ranked: RankedRecipe[]
  cooksByRecipe: Map<string, Cook[]>
  shoppingList: ShoppingItem[]
  onOpen: (recipeId: string) => void
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
}

/** Saved recipes to cook now, best first, each with why and a button for what's missing. */
export function WhatToCook({ ranked, cooksByRecipe, ...rest }: Props) {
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
        return {
          id: entry.recipe.id,
          title: entry.recipe.title,
          tier: recipeTier(cooks),
          plan: entry,
          meta: cookSummary(cooks),
        }
      })}
    />
  )
}
