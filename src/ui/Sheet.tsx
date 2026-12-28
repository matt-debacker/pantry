import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { platform } from '../platform'
import { useCoveredHeight, useHeightAboveKeyboard, useVisibleTop } from './useCoveredHeight'

const FOCUSABLE =
  'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])'

/** Fields that open the keyboard. */
const TYPED_IN =
  'textarea, input:not([type="radio"], [type="checkbox"], [type="date"], [type="file"])'

/** The elements Tab should visit, in order: one radio per group, as the browser does. */
function tabStops(panel: HTMLElement): HTMLElement[] {
  // :disabled also covers controls inside a disabled fieldset.
  const all = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.matches(':disabled') && !el.closest('[hidden]'),
  )
  const radios = all.filter(
    (el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'radio',
  )
  const radioGroups = new Set<string>()
  return all.filter((el) => {
    if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
    const group = radios.filter((r) => r.name === el.name)
    const stop = group.find((r) => r.checked) ?? group[0]
    if (el !== stop || radioGroups.has(el.name)) return false
    radioGroups.add(el.name)
    return true
  })
}

/**
 * Where focus starts: the first control, unless that is a date field. iOS opens a date field's
 * calendar as soon as it has focus, which would cover the sheet, so the panel takes focus instead.
 */
function firstFocus(panel: HTMLElement): HTMLElement {
  const first = tabStops(panel)[0]
  return !first || first.matches('input[type="date"]') ? panel : first
}

/** Each open sheet's panel and the element its focus goes back to. */
const openers = new WeakMap<Element, HTMLElement>()

/**
 * What a new sheet should give focus back to: what has focus now, or, when one sheet replaces
 * another (scan, then Looking up, then the form), whatever the first sheet would have.
 */
function currentOpener(): HTMLElement | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return null
  const owner = active.closest('[role="dialog"]')
  return (owner && openers.get(owner)) ?? active
}

/**
 * A bottom sheet: a modal dialog over a dimmed screen. It keeps Tab inside and gives focus back
 * to whatever opened it. `closeOn` says what dismisses it besides its own buttons: a menu closes
 * on Escape or a tap outside; a form closes only through its buttons, so nothing typed is lost.
 * While the on-screen keyboard is open, the sheet fits in the space above it. A form does so by
 * growing to its full height and scrolling inside, and keeps that height until it is closed, so
 * its top stays in one place however often the keyboard opens and closes.
 */
export function Sheet({
  label,
  onClose,
  closeOn = 'any',
  className,
  handle = true,
  children,
}: {
  label: string
  onClose: () => void
  closeOn?: 'any' | 'escape' | 'buttons'
  className?: string
  handle?: boolean
  children: ReactNode
}) {
  const sheet = useRef<HTMLDivElement>(null)
  // Read on the first render, before an autoFocus field inside the sheet takes focus.
  const [opener] = useState(currentOpener)
  // Read through refs so new props each render don't move focus.
  const close = useRef(onClose)
  const dismiss = useRef(closeOn)
  useEffect(() => {
    close.current = onClose
    dismiss.current = closeOn
  })

  // A layout effect, so that when one sheet replaces another the old one gives focus back before
  // the new one (or an autoFocus field in it) takes it.
  useLayoutEffect(() => {
    const panel = sheet.current
    if (!panel) return
    if (opener) openers.set(panel, opener)
    if (!panel.contains(document.activeElement)) firstFocus(panel).focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dismiss.current !== 'buttons' && !e.defaultPrevented) close.current()
        return
      }
      if (e.key !== 'Tab') return
      e.preventDefault()
      const items = tabStops(panel)
      if (items.length === 0) return panel.focus()
      const at = items.indexOf(document.activeElement as HTMLElement)
      // From outside the list (the panel itself), Tab goes to the first stop, Shift+Tab the last.
      const next = at < 0 ? (e.shiftKey ? items.length - 1 : 0) : at + (e.shiftKey ? -1 : 1)
      items[(next + items.length) % items.length].focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (opener?.isConnected) opener.focus()
    }
  }, [opener])

  useLayoutEffect(() => platform.holdPage?.(), [])

  const covered = useCoveredHeight()
  const visible = useHeightAboveKeyboard()
  const visibleTop = useVisibleTop()
  const [arrived, setArrived] = useState(false)
  const [keyboardUsed, setKeyboardUsed] = useState<false | 'arriving' | 'arrived'>(false)
  // The keyboard can cover the field being typed in, or the next one its arrows go to.
  useLayoutEffect(() => {
    const panel = sheet.current
    if (!visible || !panel) return
    const reveal = () => {
      const field = document.activeElement
      // The keyboard may still be closing after a field behind the sheet.
      if (!field?.matches(TYPED_IN) || !panel.contains(field)) return
      // Measured once the form has its full height, on the render this asks for.
      if (!keyboardUsed) return setKeyboardUsed(arrived ? 'arrived' : 'arriving')
      field.scrollIntoView?.({ block: 'nearest' })
    }
    reveal()
    panel.addEventListener('focusin', reveal)
    return () => panel.removeEventListener('focusin', reveal)
  }, [visible, arrived, keyboardUsed])

  // How far a form has to rise to its full height, so that it slides there instead of jumping.
  useLayoutEffect(() => {
    const panel = sheet.current
    if (keyboardUsed !== 'arrived' || !panel) return
    const full = panel.offsetHeight
    panel.style.height = 'auto'
    panel.style.setProperty('--keyboard-height', '0px')
    const before = panel.offsetHeight
    panel.style.height = ''
    panel.style.removeProperty('--keyboard-height')
    panel.style.setProperty('--rise', `${Math.max(0, full - before)}px`)
  }, [keyboardUsed])

  const backdropClass = [
    'sheet-backdrop',
    visible > 0 && 'above-keyboard',
    keyboardUsed && 'keyboard-used',
    // A sheet that is still sliding in just carries on.
    keyboardUsed === 'arrived' && 'rises',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={backdropClass}
      style={
        visible
          ? ({
              '--covered-height': `${covered}px`,
              '--visible-height': `${visible}px`,
              '--visible-top': `${visibleTop}px`,
              '--keyboard-height': `${covered + visibleTop}px`,
            } as CSSProperties)
          : undefined
      }
      onClick={() => dismiss.current === 'any' && close.current()}
    >
      <div
        ref={sheet}
        className={className ? `sheet ${className}` : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onAnimationEnd={(e) => e.target === e.currentTarget && setArrived(true)}
      >
        {handle && <div className="sheet-handle" aria-hidden="true" />}
        {children}
      </div>
    </div>
  )
}
