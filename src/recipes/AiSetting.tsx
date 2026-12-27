import { useEffect } from 'react'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ErrorMessage } from '../ui/ErrorMessage'

/** The household's on/off switch for AI suggestions. Shows nothing when AI isn't available. */
export function AiSetting({ ideas }: { ideas: RecipeIdeas }) {
  const { on, loadSetting } = ideas
  useEffect(() => void loadSetting(), [loadSetting])
  if (on === null) return null
  return (
    <section className="ai-setting">
      <h3>AI suggestions</h3>
      <p className="hint">
        Claude writes new recipes that use what’s in your pantry, expiring food first. Turning this
        on, for everyone in your household, sends your pantry items (names, amounts and expiry
        dates) and any styles or tags picked to Anthropic when someone asks for ideas. Nobody’s name
        or email is sent.
      </p>
      <label className="ai-toggle">
        <input
          type="checkbox"
          checked={on}
          disabled={ideas.saving}
          onChange={(event) => void ideas.changeSetting(event.target.checked)}
        />
        Suggest new recipes
      </label>
      <ErrorMessage>{ideas.settingError}</ErrorMessage>
    </section>
  )
}
