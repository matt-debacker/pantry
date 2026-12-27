import { useEffect } from 'react'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ErrorMessage } from '../ui/ErrorMessage'

/** The household's on/off switch for what Claude does with recipes. Shows nothing when AI isn't available. */
export function AiSetting({ ideas }: { ideas: RecipeIdeas }) {
  const { on, loadSetting } = ideas
  useEffect(() => void loadSetting(), [loadSetting])
  if (on === null) return null
  return (
    <section className="ai-setting">
      <h3>AI for recipes</h3>
      <p className="hint">
        Claude can write new recipes that use what’s in your pantry, expiring food first, and read a
        recipe from a photo. Turning this on, for everyone in your household, sends Anthropic your
        pantry items (names, amounts and expiry dates) and any tags picked when someone asks for
        ideas, and the photo when someone imports one. Nobody’s name or email is sent.
      </p>
      <label className="ai-toggle">
        <input
          type="checkbox"
          checked={on}
          disabled={ideas.saving}
          onChange={(event) => void ideas.changeSetting(event.target.checked)}
        />
        Use AI for recipes
      </label>
      <ErrorMessage>{ideas.settingError}</ErrorMessage>
    </section>
  )
}
