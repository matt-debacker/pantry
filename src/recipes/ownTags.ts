import { platform } from '../platform'
import { MAX_STYLE_LENGTH } from '@shelftotable/core/recipes/suggestClient'

/** Enough to choose from without the list pushing the ideas off the screen. */
export const MAX_OWN_TAGS = 10

const keyFor = (householdId: string) => `pantry.ideaTags.${householdId}`

/** The tags typed on this device for new recipe ideas, oldest first. */
export function loadOwnTags(householdId: string): string[] {
  try {
    const saved: unknown = JSON.parse(platform.storage().getItem(keyFor(householdId)) ?? '[]')
    if (!Array.isArray(saved)) return []
    const tags = saved
      .filter((tag) => typeof tag === 'string')
      .map((tag) => tag.trim().slice(0, MAX_STYLE_LENGTH).trim())
    return [...new Set(tags)].filter(Boolean).slice(0, MAX_OWN_TAGS)
  } catch {
    return []
  }
}

export function saveOwnTags(householdId: string, tags: string[]) {
  try {
    platform.storage().setItem(keyFor(householdId), JSON.stringify(tags))
  } catch {
    // Storage can be full or blocked; the tags just won't be remembered.
  }
}
