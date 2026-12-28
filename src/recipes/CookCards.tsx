import { useState } from 'react'
import { monogram, tintFor } from '@shelftotable/core/recipes/look'
import { rankReason, type StockPlan } from '@shelftotable/core/recipes/rank'
import type { Feedback } from '@shelftotable/core/recipes/feedback'
import type { Tier } from '@shelftotable/core/recipes/tiers'
import type { ShoppingItem, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { addedText, notYetListed } from '@shelftotable/core/shopping/lines'
import { FeedbackSheet, type SheetActions } from './FeedbackSheet'
import { Icon } from '../ui/icons'
import { TierLabel } from './TierLabel'
import { useOneAtATime } from '../ui/useOneAtATime'

export type CardFeedback = SheetActions & { mark?: Feedback }

export interface CookCard {
  id: string
  title: string
  tier?: Tier | null
  description?: string
  plan: StockPlan
  meta?: string
  feedback: CardFeedback
}

interface Props {
  cards: CookCard[]
  shoppingList: ShoppingItem[]
  onOpen: (id: string) => void
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
}

/** Things to cook, each with what it uses up, what to buy, and a button to list what's missing. */
export function CookCards({ cards, shoppingList, onOpen, onAddToList }: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const { busy, run } = useOneAtATime()
  // The card whose feedback sheet is open.
  const [open, setOpen] = useState<string | null>(null)
  const sheetFor = cards.find((card) => card.id === open)

  const addMissing = ({ title, plan }: CookCard) =>
    run(async () => {
      setStatus(null)
      const added = await onAddToList(plan.toBuy)
      if (added !== null) setStatus(`${title}: ${addedText(added)}`)
    })

  return (
    <>
      {status && <p role="status">{status}</p>}
      <ol className="recipes">
        {cards.map((card) => {
          const { id, title, tier = null, description, plan, meta } = card
          const listed = notYetListed(plan.toBuy, shoppingList).length === 0
          const attention = plan.usesUp.length + plan.toBuy.length + plan.mayWork.length > 0
          return (
            <li key={id} className="cook-card">
              <button type="button" className="recipe-card" onClick={() => onOpen(id)}>
                <span className={`monogram tint-${tintFor(id)}`} aria-hidden="true">
                  {monogram(title)}
                </span>
                <span className="recipe-text">
                  <span className="recipe-heading">
                    <span className="recipe-title">{title}</span>
                    <TierLabel tier={tier} />
                  </span>
                  {description && <span className="recipe-description">{description}</span>}
                  <span className={`stock-line tone-${attention ? 'warn' : 'good'}`}>
                    {rankReason(plan)}
                  </span>
                  {meta && <span className="meta">{meta}</span>}
                </span>
              </button>
              <div className="card-actions">
                {plan.toBuy.length > 0 && (
                  <button
                    type="button"
                    className="add-missing"
                    aria-label={`${listed ? 'On the shopping list' : 'Add missing to list'}: ${title}`}
                    disabled={busy || listed}
                    onClick={() => void addMissing(card)}
                  >
                    {listed ? 'On the shopping list' : 'Add missing to list'}
                  </button>
                )}
                <button
                  type="button"
                  className="give-feedback"
                  aria-label={`Feedback: ${title}`}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(id)}
                >
                  <Icon name="more" size={18} />
                  Feedback
                </button>
              </div>
            </li>
          )
        })}
      </ol>
      {sheetFor && (
        <FeedbackSheet
          title={sheetFor.title}
          {...sheetFor.feedback}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
