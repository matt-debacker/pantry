import { useRef, type FormEvent, type Ref } from 'react'

interface Props {
  /** Names the input for a screen reader. */
  label: string
  placeholder: string
  maxLength?: number
  value: string
  onChange: (value: string) => void
  /** Adds what was typed. Not called while it is blank or `busy`. */
  onAdd: () => void
  busy?: boolean
  /** Whether Add is the main button of its screen. */
  primary?: boolean
  /** For a screen that moves the focus here itself. */
  inputRef?: Ref<HTMLInputElement>
}

/**
 * An input with an Add button, for adding several things in a row: the input keeps the focus
 * after each one, so the iPhone keyboard stays open.
 */
export function AddLine(props: Props) {
  const form = useRef<HTMLFormElement>(null)
  const blank = !props.value.trim()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (blank || props.busy) return
    props.onAdd()
    form.current?.querySelector('input')?.focus()
  }

  return (
    <form
      ref={form}
      className="add-line"
      onSubmit={submit}
      // A tap on Add would take focus from the input, which closes the keyboard. This is on the
      // form because a disabled button, as after a double tap, gets no mouse events.
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}
    >
      <input
        ref={props.inputRef}
        aria-label={props.label}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <button
        type="submit"
        className={props.primary ? 'primary' : undefined}
        disabled={blank || props.busy}
      >
        Add
      </button>
    </form>
  )
}
