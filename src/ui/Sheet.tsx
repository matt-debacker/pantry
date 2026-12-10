import { useEffect, useRef, type ReactNode } from 'react'

const FOCUSABLE =
  'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])'

/** The elements Tab should visit, in order: one radio per group, as the browser does. */
function tabStops(panel: HTMLElement): HTMLElement[] {
  const all = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled') && !el.closest('[hidden]'),
  )
  const radioGroups = new Set<string>()
  return all.filter((el) => {
    if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
    const group = [...panel.querySelectorAll<HTMLInputElement>(`input[name="${el.name}"]`)]
    const stop = group.find((r) => r.checked) ?? group[0]
    if (el !== stop || radioGroups.has(el.name)) return false
    radioGroups.add(el.name)
    return true
  })
}

/**
 * A bottom sheet: a modal dialog over a dimmed screen. It keeps Tab inside and gives focus back
 * to whatever opened it. `closeOn` says what dismisses it besides its own buttons: a menu closes
 * on Escape or a tap outside; a form closes only through its buttons, so nothing typed is lost.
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
  // Read through refs so new props each render don't move focus.
  const close = useRef(onClose)
  const dismiss = useRef(closeOn)
  useEffect(() => {
    close.current = onClose
    dismiss.current = closeOn
  })

  useEffect(() => {
    const panel = sheet.current
    if (!panel) return
    // What had focus before the sheet's own content took it (an autoFocus field, say).
    const active = document.activeElement
    const opener = active instanceof HTMLElement && !panel.contains(active) ? active : null
    if (!panel.contains(document.activeElement)) (tabStops(panel)[0] ?? panel).focus()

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
      items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [])

  return (
    <div className="sheet-backdrop" onClick={() => dismiss.current === 'any' && close.current()}>
      <div
        ref={sheet}
        className={className ? `sheet ${className}` : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {handle && <div className="sheet-handle" aria-hidden="true" />}
        {children}
      </div>
    </div>
  )
}
