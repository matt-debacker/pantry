/** The household's on/off switch for AI suggestions, saying what it sends while it is off. */
export function AiSetting({
  on,
  saving,
  error,
  onChange,
}: {
  on: boolean
  saving: boolean
  error: string | null
  onChange: (on: boolean) => void
}) {
  return (
    <div className="ai-setting">
      <label className="ai-toggle">
        <input
          type="checkbox"
          checked={on}
          disabled={saving}
          onChange={(event) => onChange(event.target.checked)}
        />
        AI suggestions
      </label>
      {!on && (
        <p className="hint">
          Claude writes new recipes that use what’s in your pantry, expiring food first. Turning
          this on, for everyone in your household, sends your pantry items (names, amounts and
          expiry dates) to Anthropic. Nobody’s name or email is sent.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  )
}
