import { useRef, useState } from 'react'
import { cookSummary } from '@shelftotable/core/recipes/format'
import { monogram, tintFor } from '@shelftotable/core/recipes/look'
import { rankReason, type RankedRecipe } from '@shelftotable/core/recipes/rank'
import type { Cook, ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import {
  suggestRequest,
  type SuggestClient,
  type SuggestResult,
} from '@shelftotable/core/recipes/suggestClient'
import { addedText, notYetListed } from '@shelftotable/core/shopping/lines'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import { AiSetting } from './AiSetting'
import { useSuggestions } from './useSuggestions'

interface Props {
  /** Best first. */
  ranked: RankedRecipe[]
  cooksByRecipe: Map<string, Cook[]>
  shoppingList: ShoppingItem[]
  stocked: StockedBatch[]
  /** Asks Claude about the top recipes; left out where AI isn't available. */
  suggest?: SuggestClient
  onOpen: (recipeId: string) => void
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
}

/** Why the usual ranking is showing instead of Claude's picks. */
function noPicksNote(result: SuggestResult): string {
  if (!('error' in result)) return 'Claude had no picks this time. Here’s the usual list.'
  return result.error === 'daily_cap'
    ? 'You’ve used all your AI suggestions for now. Here’s the usual list.'
    : 'AI suggestions are unavailable right now. Here’s the usual list.'
}

/**
 * Recipes to cook now, best first, each with why and a button for what's missing. With AI turned
 * on, Claude's picks come first with its reasons; without an answer the ranking stands by itself.
 */
export function WhatToCook({
  ranked,
  cooksByRecipe,
  shoppingList,
  stocked,
  suggest,
  onOpen,
  onAddToList,
}: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Blocks a second tap that lands before the disabled button renders.
  const adding = useRef(false)
  const ai = useSuggestions(suggest, ranked.length > 0 ? suggestRequest(ranked, stocked) : null)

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

  const setting = ai.on !== null && (
    <AiSetting
      on={ai.on}
      saving={ai.saving}
      error={ai.settingError}
      onChange={(on) => void ai.changeSetting(on)}
    />
  )

  if (ranked.length === 0) {
    return (
      <>
        {setting}
        <p className="hint">
          Nothing in your recipes is close with what’s in stock. Add more to the pantry or save more
          recipes.
        </p>
      </>
    )
  }

  // Only recipes from the ranking: an id Claude made up is dropped, and a repeat counts once.
  const reasons = new Map<string, string>()
  if (ai.result && 'suggestions' in ai.result) {
    for (const { recipeId, reason } of ai.result.suggestions) {
      if (!reasons.has(recipeId)) reasons.set(recipeId, reason)
    }
  }
  const picks = [...reasons.keys()].flatMap((id) => ranked.filter((r) => r.recipe.id === id))
  const others = ranked.filter((r) => !reasons.has(r.recipe.id))

  const card = (entry: RankedRecipe) => {
    const { recipe, toBuy, usesUp, mayWork } = entry
    const listed = notYetListed(toBuy, shoppingList).length === 0
    const reason = reasons.get(recipe.id)
    return (
      <li key={recipe.id}>
        <button type="button" className="recipe-card" onClick={() => onOpen(recipe.id)}>
          <span className={`monogram tint-${tintFor(recipe.id)}`} aria-hidden="true">
            {monogram(recipe.title)}
          </span>
          <span className="recipe-text">
            <span className="recipe-title">{recipe.title}</span>
            {reason && <span className="ai-reason">{reason}</span>}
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
  }

  return (
    <>
      {setting}
      {ai.asking && (
        <p role="status" className="ai-note">
          Asking Claude what to cook…
        </p>
      )}
      {ai.result && picks.length === 0 && (
        <p role="status" className="ai-note">
          {noPicksNote(ai.result)}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {picks.length > 0 && (
        <section className="ai-picks" aria-label="Claude’s picks">
          <h3>Claude’s picks</h3>
          <ol className="recipes">{picks.map(card)}</ol>
          {others.length > 0 && <h3>More you could cook</h3>}
        </section>
      )}
      {others.length > 0 && <ol className="recipes">{others.map(card)}</ol>}
    </>
  )
}
