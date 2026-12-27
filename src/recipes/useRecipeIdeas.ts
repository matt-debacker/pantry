import { useCallback, useRef, useState } from 'react'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import type { Suggestion } from '@shelftotable/core/recipes/ideas'
import {
  suggestRequest,
  type SuggestClient,
  type SuggestError,
} from '@shelftotable/core/recipes/suggestClient'
import { loadOwnTags, saveOwnTags } from './ownTags'
import { useOneAtATime } from '../ui/useOneAtATime'

export type RecipeIdeas = ReturnType<typeof useRecipeIdeas>

/**
 * The household's AI setting and the recipes Claude last suggested. Kept above the tabs, so
 * looking at the shopping list doesn't lose suggestions that would cost another call.
 */
export function useRecipeIdeas(client: SuggestClient | undefined, householdId = '') {
  /** Null until the setting is known. */
  const [on, setOn] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [settingError, setSettingError] = useState<string | null>(null)
  const [styles, setStyles] = useState<string[]>([])
  const [ownTags, setOwnTags] = useState(() => loadOwnTags(householdId))
  /** Null until Claude has answered once. */
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null)
  const [failure, setFailure] = useState<SuggestError | null>(null)
  // A second tap would pay for a second call.
  const { busy: asking, run } = useOneAtATime()
  const titles = useRef<string[]>([])

  const loadSetting = useCallback(async () => {
    try {
      if (client) setOn(await client.isOn())
    } catch {
      // Never read, such as before the migration is applied, it isn't offered. Read before, it stays.
    }
  }, [client])

  async function changeSetting(next: boolean) {
    if (!client) return
    setSaving(true)
    setSettingError(null)
    try {
      await client.setOn(next)
      setOn(next)
    } catch {
      setSettingError('Could not change the AI setting. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function ask(stocked: StockedBatch[], units: Unit[]) {
    const request = suggestRequest(stocked, units, { styles, avoid: titles.current })
    if (!client || !request) return
    await run(async () => {
      setFailure(null)
      const result = await client.suggest(request)
      if ('error' in result) {
        setFailure(result.error)
        // Someone else in the household turned it off.
        if (result.error === 'ai_off') setOn(false)
        return
      }
      titles.current.push(...result.recipes.map((recipe) => recipe.title))
      setSuggestions(result.recipes.map((recipe) => ({ ...recipe, id: crypto.randomUUID() })))
    })
  }

  function changeTags(next: string[]) {
    setOwnTags(next)
    saveOwnTags(householdId, next)
  }

  return {
    available: client !== undefined,
    on,
    saving,
    settingError,
    loadSetting,
    changeSetting,
    styles,
    toggleStyle: (style: string) =>
      setStyles((now) => (now.includes(style) ? now.filter((s) => s !== style) : [...now, style])),
    ownTags,
    /** Adds a tag of the person's own, already picked. */
    addTag: (tag: string) => {
      changeTags([...ownTags, tag])
      setStyles((now) => [...now, tag])
    },
    removeTag: (tag: string) => {
      changeTags(ownTags.filter((own) => own !== tag))
      setStyles((now) => now.filter((style) => style !== tag))
    },
    suggestions,
    failure,
    asking,
    ask,
    /** Takes away a suggestion that is now a saved recipe. */
    remove: (id: string) => setSuggestions((now) => now?.filter((s) => s.id !== id) ?? null),
  }
}
