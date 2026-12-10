import { useLayoutEffect, useRef } from 'react'
import { Icon, type IconName } from '../ui/icons'
import type { Tab } from './TabBar'

export type AddAction = 'scan' | 'item' | 'recipe'

/** A pick from the sheet; `id` changes on every pick so the same action can repeat. */
export interface AddRequest {
  action: AddAction
  id: number
}

const ACTIONS: { action: AddAction; label: string; icon: IconName; tab: Tab }[] = [
  { action: 'scan', label: 'Scan barcode', icon: 'scan', tab: 'pantry' },
  { action: 'item', label: 'Add item', icon: 'jar', tab: 'pantry' },
  { action: 'recipe', label: 'New recipe', icon: 'book', tab: 'recipes' },
]

/** The menu behind the Add button: the current tab's actions first, then the rest. */
export function AddSheet({
  tab,
  onPick,
  onClose,
}: {
  tab: Tab
  onPick: (action: AddAction) => void
  onClose: () => void
}) {
  const sheet = useRef<HTMLDivElement>(null)
  // A layout effect, so that on a pick focus goes back to Add before the screen that opens
  // focuses its own first field, and not after.
  useLayoutEffect(() => {
    // Remember what had focus (the Add button) and give it back on close.
    const opener = document.activeElement as HTMLElement | null
    sheet.current?.querySelector('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'Tab') return
      // Keep focus inside the sheet while it is open.
      const buttons = [...(sheet.current?.querySelectorAll('button') ?? [])]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next =
        at < 0
          ? e.shiftKey
            ? buttons.length - 1
            : 0
          : (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length
      e.preventDefault()
      buttons[next]?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [onClose])

  const here = ACTIONS.filter((a) => a.tab === tab)
  const others = ACTIONS.filter((a) => a.tab !== tab)
  const option = ({ action, label, icon }: (typeof ACTIONS)[number]) => (
    <li key={action}>
      <button type="button" className="sheet-option" onClick={() => onPick(action)}>
        <span className="sheet-icon">
          <Icon name={icon} size={20} />
        </span>
        {label}
      </button>
    </li>
  )

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={sheet}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Add"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <h2>Add</h2>
        <ul className="sheet-options">{(here.length ? here : others).map(option)}</ul>
        {here.length > 0 && (
          <>
            <h3 className="overline">Also</h3>
            <ul className="sheet-options">{others.map(option)}</ul>
          </>
        )}
      </div>
    </div>
  )
}
