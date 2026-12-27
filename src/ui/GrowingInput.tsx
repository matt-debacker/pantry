import type { ChangeEvent, KeyboardEvent } from 'react'

const joinLines = (text: string) => text.replace(/[\r\n]+/g, ' ')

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
    if (event.key !== 'Enter') return
    // Return also accepts a suggestion while typing in some languages. Safari has already ended
    // the composition by then, and only the key code 229 tells the two apart.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  /** Pasted lines become one, with the cursor kept after the pasted text. */
  function change({ target }: ChangeEvent<HTMLTextAreaElement>) {
    const joined = joinLines(target.value)
    if (joined !== target.value) {
      const cursor = joinLines(target.value.slice(0, target.selectionStart)).length
      target.value = joined
      target.setSelectionRange(cursor, cursor)
    }
    onChange(joined)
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
        onChange={change}
        onKeyDown={submitOnReturn}
      />
    </div>
  )
}
