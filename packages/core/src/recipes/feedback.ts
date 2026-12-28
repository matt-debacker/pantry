import { daysUntil, toISODate } from '../inventory/dates'
import type { DislikedIdea, FeedbackReason } from './suggestClient'

export type { FeedbackReason }

/** "up" is more like this, "down" less like this. */
export type FeedbackKind = 'up' | 'down' | 'not_tonight'

export const FEEDBACK_REASONS: { value: FeedbackReason; label: string }[] = [
  { value: 'too_long', label: 'Takes too long' },
  { value: 'not_our_taste', label: 'Not our taste' },
  { value: 'too_much_to_buy', label: 'Too much to buy' },
]

/** How long "less like this" counts, fading over that time. */
export const DISLIKE_FADE_DAYS = 28
/** The most ideas of each kind that go to Claude. */
export const MAX_SENT_FEEDBACK = 10

/** What feedback is about: a saved recipe, or an idea, which is known by its title. */
export interface FeedbackTarget {
  recipeId: string | null
  title: string
}

export interface FeedbackInput extends FeedbackTarget {
  kind: FeedbackKind
  reason: FeedbackReason | null
  /** The AI call that wrote the idea. */
  suggestionLogId?: string | null
  /** For an idea turned down: what an evaluation case can be built from. */
  context?: unknown
}

export interface Feedback extends FeedbackTarget {
  id: string
  kind: FeedbackKind
  reason: FeedbackReason | null
  createdAt: string
}

export const sameTarget = (a: FeedbackTarget, b: FeedbackTarget) =>
  a.recipeId === b.recipeId && (a.recipeId !== null || a.title === b.title)

/** Whole days since it was given, by this phone's calendar. */
export const daysSince = ({ createdAt }: Feedback, today: Date) =>
  Math.max(0, -daysUntil(toISODate(new Date(createdAt)), today))

/** A "less like this" old enough no longer counts. */
const current = (feedback: Feedback, today: Date) =>
  feedback.kind !== 'down' || daysSince(feedback, today) < DISLIKE_FADE_DAYS

/** The more or less like this that stands for a target. `feedback` is newest first. */
export function markFor(
  feedback: Feedback[],
  target: FeedbackTarget,
  today = new Date(),
): Feedback | undefined {
  const mark = feedback.find((f) => f.kind !== 'not_tonight' && sameTarget(f, target))
  return mark && current(mark, today) ? mark : undefined
}

export const hiddenTonight = (
  feedback: Feedback[],
  target: FeedbackTarget,
  today = new Date(),
): boolean =>
  feedback.some(
    (f) => f.kind === 'not_tonight' && sameTarget(f, target) && daysSince(f, today) === 0,
  )

/** "You asked for less like this last week", or null when nothing stands. */
export function feedbackNote(mark: Feedback | undefined, today = new Date()): string | null {
  if (!mark) return null
  if (mark.kind === 'up') return 'You asked for more like this'
  const days = daysSince(mark, today)
  const when =
    days === 0
      ? 'today'
      : days === 1
        ? 'yesterday'
        : days < 7
          ? `${days} days ago`
          : days < 14
            ? 'last week'
            : `${Math.floor(days / 7)} weeks ago`
  return `You asked for less like this ${when}`
}

/**
 * All of the feedback that goes to Claude: the titles of its own ideas marked more or less like
 * this, newest first, with the reason. Nothing about saved recipes, and never "not tonight".
 */
export function feedbackForClaude(
  feedback: Feedback[],
  today = new Date(),
): { liked: string[]; disliked: DislikedIdea[] } {
  const marks = new Map<string, Feedback>()
  for (const f of feedback) {
    if (f.recipeId === null && f.kind !== 'not_tonight' && !marks.has(f.title)) {
      marks.set(f.title, f)
    }
  }
  const standing = [...marks.values()].filter((f) => current(f, today))
  return {
    liked: standing
      .filter((f) => f.kind === 'up')
      .slice(0, MAX_SENT_FEEDBACK)
      .map((f) => f.title),
    disliked: standing
      .filter((f) => f.kind === 'down')
      .slice(0, MAX_SENT_FEEDBACK)
      .map(({ title, reason }) => ({ title, reason })),
  }
}
