import { useCallback, useRef, useState } from 'react'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import type { Suggestion } from '@shelftotable/core/recipes/ideas'
import {
  suggestRequest,
  type Style,
  type SuggestClient,
  type SuggestError,
} from '@shelftotable/core/recipes/suggestClient'

export type RecipeIdeas = ReturnType<typeof useRecipeIdeas>

/**
 * The household's AI setting and the recipes Claude last suggested. Kept above the tabs, so
 * looking at the shopping list doesn't lose suggestions that would cost another call.
 */
export function useRecipeIdeas(client: SuggestClient | undefined) {
  /** Null until the setting is known. */
  const [on, setOn] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [settingError, setSettingError] = useState<string | null>(null)
  const [styles, setStyles] = useState<Style[]>([])
  /** Null until Claude has answered once. */
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null)
  const [failure, setFailure] = useState<SuggestError | null>(null)
  const [asking, setAsking] = useState(false)
  // Blocks a second tap, which would pay for a second call, before the disabled button renders.
  const busy = useRef(false)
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
    if (!client || !request || busy.current) return
    busy.current = true
    setAsking(true)
    setFailure(null)
    const result = await client.suggest(request)
    busy.current = false
    setAsking(false)
    if ('error' in result) {
      setFailure(result.error)
      // Someone else in the household turned it off.
      if (result.error === 'ai_off') setOn(false)
      return
    }
    titles.current.push(...result.recipes.map((recipe) => recipe.title))
    setSuggestions(result.recipes.map((recipe) => ({ ...recipe, id: crypto.randomUUID() })))
  }

  return {
    available: client !== undefined,
    on,
    saving,
    settingError,
    loadSetting,
    changeSetting,
    styles,
    toggleStyle: (style: Style) =>
      setStyles((now) => (now.includes(style) ? now.filter((s) => s !== style) : [...now, style])),
    suggestions,
    failure,
    asking,
    ask,
    /** Takes away a suggestion that is now a saved recipe. */
    remove: (id: string) => setSuggestions((now) => now?.filter((s) => s.id !== id) ?? null),
  }
}
