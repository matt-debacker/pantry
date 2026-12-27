import type { KeyboardEvent } from 'react'

/** A one-line text field that wraps and grows taller instead of cutting off long text. */
export function GrowingInput({
  label,
  placeholder,
  value,
  onChange,
  className = '',
}: {
  /** Its name for screen readers. */
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  /** Return submits the form, as in any one-line field. */
  function submitOnReturn(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Return also accepts a suggestion while typing in some languages.
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  return (
    // The CSS draws data-value invisibly behind the field, which gives it its height.
    <div className={`growing-input ${className}`} data-value={value || placeholder}>
      <textarea
        aria-label={label}
        rows={1}
        enterKeyHint="go"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))}
        onKeyDown={submitOnReturn}
      />
    </div>
  )
}
