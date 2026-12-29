import type { Recipe } from './types'

/** The database refuses more than these. */
export const MAX_RECIPE_TAGS = 10
export const MAX_TAG_LENGTH = 40

/** Tags that differ only in case are the same tag. */
export const tagKey = (tag: string) => tag.replace(/\s+/g, ' ').trim().toLowerCase()

/** Trimmed, with blank and repeated tags dropped; the first spelling of each is kept. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Map<string, string>()
  for (const tag of tags) {
    const clean = tag.replace(/\s+/g, ' ').trim()
    if (clean && !seen.has(tagKey(clean))) seen.set(tagKey(clean), clean)
  }
  return [...seen.values()]
}

/**
 * The tags with `typed` added. A tag the household already uses keeps that spelling, so "thai"
 * doesn't become a second "Thai". Nothing is added past the limit.
 */
export function addedTags(tags: string[], typed: string, known: string[]): string[] {
  if (tags.length >= MAX_RECIPE_TAGS) return tags
  const spelled = known.find((tag) => tagKey(tag) === tagKey(typed)) ?? typed
  return cleanTags([...tags, spelled])
}

/** A tag some recipe has, and how many have it. */
export interface TagCount {
  tag: string
  count: number
}

/** Every tag on these recipes, by name. */
export function tagCounts(recipes: Recipe[]): TagCount[] {
  const counts = new Map<string, TagCount>()
  for (const recipe of recipes) {
    for (const tag of cleanTags(recipe.tags ?? [])) {
      const known = counts.get(tagKey(tag))
      if (known) known.count += 1
      else counts.set(tagKey(tag), { tag, count: 1 })
    }
  }
  return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag))
}

/** The recipes that have every one of the tags. No tags finds them all. */
export function withTags(recipes: Recipe[], tags: string[]): Recipe[] {
  const wanted = tags.map(tagKey)
  if (wanted.length === 0) return recipes
  return recipes.filter((recipe) => {
    const own = new Set((recipe.tags ?? []).map(tagKey))
    return wanted.every((tag) => own.has(tag))
  })
}
