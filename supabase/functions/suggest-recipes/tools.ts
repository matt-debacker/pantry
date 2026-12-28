// What Claude can look up in tool mode (#95). Every answer comes from the pantry the app
// sent with this request, so the tools can't reach anything else and can't change anything.
import { z } from 'zod'
import { nameMatches, words } from '../../../packages/core/src/recipes/names.ts'
import { defineTool, MAX_TOOL_RESULT_CHARS, type Tool } from '../_shared/ai.ts'
import type { SuggestRequest } from '../_shared/suggestions.ts'
import { daysUntilExpiry, expiryNote, pantryLine } from './prompt.ts'

const MAX_EXPIRING_DAYS = 14
const MAX_QUERIES = 15

type Item = SuggestRequest['pantry'][number]

/** As many of the entries as fit in one result, saying how many were left out. */
function fitted<T>(entries: T[]): { items: T[]; notShown?: number } {
  // Room left for the wrapping object.
  let room = MAX_TOOL_RESULT_CHARS - 100
  let count = 0
  for (const entry of entries) {
    room -= JSON.stringify(entry).length + 1
    if (room < 0) break
    count++
  }
  const notShown = entries.length - count
  return { items: entries.slice(0, count), ...(notShown > 0 && { notShown }) }
}

/** The items with every word of the query, closest names first. */
function search(pantry: Item[], query: string): Item[] {
  const wanted = words(query)
  if (wanted.length === 0) return []
  return pantry
    .filter((item) => {
      const name = new Set(words(item.name))
      return wanted.every((word) => name.has(word))
    })
    .sort((a, b) => Number(nameMatches(query, b.name)) - Number(nameMatches(query, a.name)))
}

/** Undated items go last. */
const byExpiry = (a: Item, b: Item) =>
  (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999')

export function pantryTools({ pantry: sent, today }: SuggestRequest): Tool[] {
  // Sorted here, so a list that is cut short always keeps what expires soonest.
  const pantry = [...sent].sort(byExpiry)
  return [
    defineTool({
      name: 'list_pantry',
      description:
        'The names of everything in the pantry, soonest expiry first, marked (expired) or (soon) where that applies. No amounts. Call it first.',
      input: z.strictObject({}),
      // The status goes with the name, so Claude can't pick expired food without knowing.
      run: () =>
        fitted(
          pantry.map(({ name, expiryDate }) => {
            const status = expiryNote(expiryDate, today)
            return status ? `${name} (${status})` : name
          }),
        ),
    }),
    defineTool({
      name: 'get_expiring_items',
      description: `Items that are expired or expire within this many days (at most ${MAX_EXPIRING_DAYS}), with amounts and dates.`,
      input: z.strictObject({ days: z.number().int().min(0) }),
      run: ({ days }) => {
        const within = Math.min(days, MAX_EXPIRING_DAYS)
        return fitted(
          pantry
            .filter((item) => item.expiryDate && daysUntilExpiry(item.expiryDate, today) <= within)
            .map((item) => pantryLine(item, today)),
        )
      },
    }),
    defineTool({
      name: 'search_pantry',
      description: `Amounts and expiry dates of the pantry items matching each search, such as "flour" or "chicken". Put every food you want to check in one call (at most ${MAX_QUERIES}).`,
      input: z.strictObject({ queries: z.array(z.string().min(1).max(200)).max(MAX_QUERIES) }),
      run: ({ queries }) => {
        const found = new Set(queries.flatMap((query) => search(pantry, query)))
        return fitted([...found].map((item) => pantryLine(item, today)))
      },
    }),
  ]
}
