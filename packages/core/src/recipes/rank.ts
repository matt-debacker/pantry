import { daysUntil, expiryStatus } from '../inventory/dates'
import { daysSince, DISLIKE_FADE_DAYS, hiddenTonight, markFor, type Feedback } from './feedback'
import { unitFactor } from '../inventory/reference'
import type { StockedBatch, Unit } from '../inventory/types'
import { planCook, plannedPurchases, type PlanLine } from './matching'
import { cookableStock, isWater } from './stock'
import { recipeTier, type Tier } from './tiers'
import type { Cook, IngredientMatch, Recipe, ShoppingItemInput } from './types'

/** Weights for ranking what to cook. Coverage is worth 0 to 1, so the rest are relative to that. */
export const RANKING = {
  /** Each expiring item used. Two outweigh having every ingredient: using up food comes first. */
  expiringItem: 0.6,
  /** How much an ingredient without an amount ("salt to taste") counts towards coverage. */
  noAmountLine: 0.25,
  /** Taken off a recipe cooked today, fading to nothing after this many days. */
  recentCook: 0.5,
  recentCookDays: 14,
  /** Added for the recipe's tier. An unrated recipe gets nothing, like Just OK. */
  tier: { winner: 0.25, ok: 0, loser: -0.5 } satisfies Record<Tier, number>,
  /** Added for "more like this", and taken off for "less like this", which fades. */
  moreLike: 0.15,
  lessLike: 0.5,
  /** Recipes covered less than this are left out, unless they use something expiring. */
  minCoverage: 0.5,
}

/** What cooking a recipe would use up, and what there is to buy for it. */
export interface StockPlan {
  lines: PlanLine[]
  /** Names of the expired or soon to expire items it uses, soonest first. */
  usesUp: string[]
  toBuy: ShoppingItemInput[]
  /** "Tomatoes may work for beefsteak tomatoes", for each ingredient with only something similar. */
  mayWork: string[]
}

export interface RankedRecipe extends StockPlan {
  recipe: Recipe
  /** The parts added up: coverage + expiry - recentCook + tier + feedback. */
  score: number
  parts: { coverage: number; expiry: number; recentCook: number; tier: number; feedback: number }
}

export interface StockInput {
  stocked: StockedBatch[]
  units: Unit[]
  matches: IngredientMatch[]
  /** Names of what the household always has. */
  staples: string[]
  today?: Date
}

export interface RankingInput extends StockInput {
  recipes: Recipe[]
  /** Newest first. */
  cooks: Cook[]
  /** Newest first. */
  feedback?: Feedback[]
}

/** The share of a recipe's ingredients in stock, 0 to 1. A short one counts for the part there is. */
function coverageOf(lines: PlanLine[]): number {
  let total = 0
  let covered = 0
  for (const { ingredient, flag, have } of lines) {
    if (isWater(ingredient.name)) continue
    const weight = ingredient.amount === null ? RANKING.noAmountLine : 1
    total += weight
    if (flag === 'missing' || flag === 'similar') continue
    covered += flag === 'short' ? (weight * (have ?? 0)) / (ingredient.amount ?? 1) : weight
  }
  return total === 0 ? 0 : covered / total
}

/**
 * Names of the expired or soon to expire products the plan draws on, soonest first. Cooking takes
 * the soonest-expiring batch first, so any use of a product reaches its expiring batch.
 */
function expiringUsed(
  lines: PlanLine[],
  stocked: StockedBatch[],
  units: Unit[],
  today: Date,
): string[] {
  const used = stocked.filter((batch) => {
    const status = expiryStatus(batch.expiryDate, today)
    if (batch.quantity <= 0 || (status !== 'expired' && status !== 'soon')) return false
    return lines.some(
      (line) =>
        line.productId === batch.productId &&
        // With an amount to subtract, only batches in a unit that converts are drawn on.
        (line.unit === null ||
          unitFactor(batch.unit, line.unit, units, batch.product.pack) !== null),
    )
  })
  used.sort((a, b) => (a.expiryDate ?? '').localeCompare(b.expiryDate ?? ''))
  return [...new Map(used.map((b) => [b.productId, b.product.name])).values()]
}

/** Checks a recipe, saved or not, against what's in stock and safe to cook. */
export function planStock(
  recipe: Recipe,
  { stocked, units, matches, staples, today = new Date() }: StockInput,
): StockPlan {
  // Expired meat and fish count as something to buy, never as in stock or to use up.
  const cookable = cookableStock(stocked, today)
  const lines = planCook(recipe, cookable, units, matches, {}, staples, today)
  return {
    lines,
    usesUp: expiringUsed(lines, cookable, units, today),
    toBuy: plannedPurchases(recipe, lines),
    // Once each, also for an ingredient that is in two sections.
    mayWork: [
      ...new Set(
        lines.flatMap(({ similar, ingredient }) =>
          similar ? [`${similar} may work for ${ingredient.name}`] : [],
        ),
      ),
    ],
  }
}

function recentCookPenalty(cooks: Cook[], today: Date): number {
  if (cooks.length === 0) return 0
  const daysAgo = Math.min(...cooks.map((c) => Math.max(0, -daysUntil(c.cookedOn, today))))
  return RANKING.recentCook * Math.max(0, 1 - daysAgo / RANKING.recentCookDays)
}

function feedbackScore(mark: Feedback | undefined, today: Date): number {
  if (!mark) return 0
  if (mark.kind === 'up') return RANKING.moreLike
  return -RANKING.lessLike * (1 - daysSince(mark, today) / DISLIKE_FADE_DAYS)
}

/**
 * The household's recipes in the order to suggest them: ones that use up expiring food first, then
 * by how much is in stock, with Winners higher and recently cooked ones and Losers lower, and what
 * was asked for more or less of moved to match. Recipes that use nothing expiring and are mostly
 * missing are left out, and so are those put off until tomorrow.
 */
export function rankRecipes({
  recipes,
  stocked,
  units,
  matches,
  staples,
  cooks,
  feedback = [],
  today = new Date(),
}: RankingInput): RankedRecipe[] {
  const target = ({ id, title }: Recipe) => ({ recipeId: id, title })
  return recipes
    .filter((recipe) => !hiddenTonight(feedback, target(recipe), today))
    .map((recipe): RankedRecipe => {
      const plan = planStock(recipe, { stocked, units, matches, staples, today })
      const mine = cooks.filter((c) => c.recipeId === recipe.id)
      const tier = recipeTier(mine)
      const parts = {
        coverage: coverageOf(plan.lines),
        expiry: RANKING.expiringItem * plan.usesUp.length,
        recentCook: recentCookPenalty(mine, today),
        tier: tier ? RANKING.tier[tier] : 0,
        feedback: feedbackScore(markFor(feedback, target(recipe), today), today),
      }
      const score = parts.coverage + parts.expiry - parts.recentCook + parts.tier + parts.feedback
      return { recipe, score, parts, ...plan }
    })
    .filter((r) => r.usesUp.length > 0 || r.parts.coverage >= RANKING.minCoverage)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.parts.coverage - a.parts.coverage ||
        a.recipe.title.localeCompare(b.recipe.title) ||
        a.recipe.id.localeCompare(b.recipe.id),
    )
}

/** "feta", "feta and milk" or "feta, milk and 2 more". */
function nameList(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names
  if (shown.length < 2) return shown.join('')
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** One line on why a recipe is suggested: "Uses up Spinach and Yoghurt, need to buy feta". */
export function rankReason({ usesUp, toBuy, mayWork, lines }: StockPlan): string {
  const names = [...new Set(toBuy.map((item) => item.name))]
  const checkAmounts = lines.some(({ flag }) => flag === 'unconvertible' || flag === 'unsure')
  const parts = [
    usesUp.length > 0 && `uses up ${nameList(usesUp)}`,
    names.length > 0 && `need to buy ${nameList(names)}`,
    mayWork.length > 0 && nameList(mayWork),
    names.length + mayWork.length === 0 &&
      `everything is in stock${checkAmounts ? ', but check the amounts' : ''}`,
  ]
  const reason = parts.filter(Boolean).join(', ')
  return reason[0].toUpperCase() + reason.slice(1)
}
