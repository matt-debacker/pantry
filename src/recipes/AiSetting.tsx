import { useEffect } from 'react'
import type { RecipeIdeas } from './useRecipeIdeas'
import { ErrorMessage } from '../ui/ErrorMessage'

/** The household's on/off switch for what Claude does with recipes and receipts. Shows nothing when AI isn't available. */
export function AiSetting({ ideas }: { ideas: RecipeIdeas }) {
  const { on, loadSetting } = ideas
  useEffect(() => void loadSetting(), [loadSetting])
  if (on === null) return null
  return (
    <section className="ai-setting">
      <h3>AI for recipes and receipts</h3>
      <p className="hint">
        Claude can write new recipes that use what’s in your pantry, expiring food first, and read a
        recipe or a grocery receipt from a photo. Turning this on, for everyone in your household,
        sends Anthropic your pantry items (names, amounts and expiry dates), any recipe tags and the
        names of earlier ideas marked more or less like this, with the reason, when someone asks for
        ideas, and the photo when someone imports a recipe or scans a receipt. A receipt can show
        the store, the date and part of a card number. Shelf To Table doesn’t keep receipt photos,
        or send anyone’s name or email.
      </p>
      <label className="ai-toggle">
        <input
          type="checkbox"
          checked={on}
          disabled={ideas.saving}
          onChange={(event) => void ideas.changeSetting(event.target.checked)}
        />
        Use AI for recipes and receipts
      </label>
      <ErrorMessage>{ideas.settingError}</ErrorMessage>
    </section>
  )
}
