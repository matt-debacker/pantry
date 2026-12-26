import { useRef, useState } from 'react'
import { cookSummary } from '@shelftotable/core/recipes/format'
import { monogram, tintFor } from '@shelftotable/core/recipes/look'
import { rankReason, type RankedRecipe } from '@shelftotable/core/recipes/rank'
import type { Cook, ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { addedText, notYetListed } from '@shelftotable/core/shopping/lines'

interface Props {
  /** Best first. */
  ranked: RankedRecipe[]
  cooksByRecipe: Map<string, Cook[]>
  shoppingList: ShoppingItem[]
  onOpen: (recipeId: string) => void
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
}

/** Recipes to cook now, best first, each with why and a button for what's missing. */
export function WhatToCook({ ranked, cooksByRecipe, shoppingList, onOpen, onAddToList }: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Blocks a second tap that lands before the disabled button renders.
  const adding = useRef(false)

  async function addMissing({ recipe, toBuy }: RankedRecipe) {
    if (adding.current) return
    adding.current = true
    setBusy(true)
    setStatus(null)
    try {
      const added = await onAddToList(toBuy)
      if (added !== null) setStatus(`${recipe.title}: ${addedText(added)}`)
    } finally {
      adding.current = false
      setBusy(false)
    }
  }

  if (ranked.length === 0) {
    return (
      <p className="hint">
        Nothing in your recipes is close with what’s in stock. Add more to the pantry or save more
        recipes.
      </p>
    )
  }

  return (
    <>
      {status && <p role="status">{status}</p>}
      <ol className="recipes">
        {ranked.map((entry) => {
          const { recipe, toBuy, usesUp, mayWork } = entry
          const listed = notYetListed(toBuy, shoppingList).length === 0
          return (
            <li key={recipe.id}>
              <button type="button" className="recipe-card" onClick={() => onOpen(recipe.id)}>
                <span className={`monogram tint-${tintFor(recipe.id)}`} aria-hidden="true">
                  {monogram(recipe.title)}
                </span>
                <span className="recipe-text">
                  <span className="recipe-title">{recipe.title}</span>
                  <span
                    className={`stock-line tone-${usesUp.length + toBuy.length + mayWork.length > 0 ? 'warn' : 'good'}`}
                  >
                    {rankReason(entry)}
                  </span>
                  <span className="meta">{cookSummary(cooksByRecipe.get(recipe.id) ?? [])}</span>
                </span>
              </button>
              {toBuy.length > 0 && (
                <button
                  type="button"
                  className="add-missing"
                  aria-label={`${listed ? 'On the shopping list' : 'Add missing to list'}: ${recipe.title}`}
                  disabled={busy || listed}
                  onClick={() => void addMissing(entry)}
                >
                  {listed ? 'On the shopping list' : 'Add missing to list'}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}
