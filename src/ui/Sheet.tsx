import { useEffect, useRef, type ReactNode } from 'react'

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])'

/**
 * A bottom sheet: a modal dialog that slides up over a dimmed screen. It closes on Escape or a
 * tap outside, keeps Tab inside, and gives focus back to whatever opened it.
 */
export function Sheet({
  label,
  onClose,
  className,
  children,
}: {
  label: string
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const sheet = useRef<HTMLDivElement>(null)
  // Read through a ref so a new onClose each render doesn't move focus.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const panel = sheet.current
    // What had focus before the sheet's own content took it (an autoFocus field, say).
    const opener = (
      document.activeElement && !panel?.contains(document.activeElement)
        ? document.activeElement
        : null
    ) as HTMLElement | null
    const focusable = () =>
      [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
        (el) => !el.hasAttribute('disabled'),
      )
    if (!panel?.contains(document.activeElement)) focusable()[0]?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return close.current()
      if (e.key !== 'Tab') return
      const items = focusable()
      const at = items.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [])

  return (
    <div className="sheet-backdrop" onClick={() => close.current()}>
      <div
        ref={sheet}
        className={className ? `sheet ${className}` : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        {children}
      </div>
    </div>
  )
}
