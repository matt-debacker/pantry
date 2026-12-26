import { useEffect, useState } from 'react'
import type {
  SuggestClient,
  SuggestRequest,
  SuggestResult,
} from '@shelftotable/core/recipes/suggestClient'

/**
 * The household's AI setting and Claude's suggestions for `request`, asked for again whenever the
 * request changes. `on` is null until the setting is known, or when AI isn't available at all.
 */
export function useSuggestions(client: SuggestClient | undefined, request: SuggestRequest | null) {
  const [on, setOn] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [settingError, setSettingError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<{ key: string; result: SuggestResult } | null>(null)

  useEffect(() => {
    let active = true
    client?.isOn().then(
      (value) => active && setOn(value),
      // The ranking works without it, so a setting that can't be read just isn't offered.
      () => active && setOn(null),
    )
    return () => {
      active = false
    }
  }, [client])

  // Compared as text, since a new but equal request is built on every render.
  const key = on && request ? JSON.stringify(request) : null
  useEffect(() => {
    if (!client || !key) return
    let active = true
    void client.suggest(JSON.parse(key) as SuggestRequest).then((result) => {
      if (!active) return
      setAnswer({ key, result })
      // Someone else in the household turned it off.
      if ('error' in result && result.error === 'ai_off') setOn(false)
    })
    return () => {
      active = false
    }
  }, [client, key])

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

  const result = key && answer?.key === key ? answer.result : null
  return { on, saving, settingError, changeSetting, asking: key !== null && !result, result }
}
