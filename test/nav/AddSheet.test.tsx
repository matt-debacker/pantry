import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import { AddSheet } from '../../src/nav/AddSheet'

const options = (list: HTMLElement) =>
  within(list)
    .getAllByRole('button')
    .map((b) => b.textContent)

describe('AddSheet', () => {
  it('groups every action under fixed headings', () => {
    render(<AddSheet onPick={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Pantry',
      'Recipes',
      'Shopping list',
    ])
    expect(screen.getAllByRole('list').map(options)).toEqual([
      ['Scan barcode', 'Scan receipt', 'Add item'],
      ['New recipe', 'Import from link', 'Import from photo'],
      ['Add to list'],
    ])
  })

  it.each([
    ['Scan barcode', 'scan', 'pantry'],
    ['Scan receipt', 'scanReceipt', 'pantry'],
    ['Add item', 'item', 'pantry'],
    ['New recipe', 'recipe', 'recipes'],
    ['Import from link', 'importRecipe', 'recipes'],
    ['Import from photo', 'importPhoto', 'recipes'],
    ['Add to list', 'listItem', 'shopping'],
  ])('reports %s with the tab it belongs to', async (label, action, tab) => {
    const onPick = vi.fn()
    render(<AddSheet onPick={onPick} onClose={vi.fn()} />)
    await userEvent.setup().click(screen.getByRole('button', { name: label }))
    expect(onPick).toHaveBeenCalledWith(action, tab)
  })

  it('focuses the first option', () => {
    render(<AddSheet onPick={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Scan barcode' })).toHaveFocus()
  })

  it('closes on Escape and on a tap outside the sheet, but not inside it', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    const { container } = render(<AddSheet onPick={vi.fn()} onClose={onClose} />)
    await user.click(screen.getByRole('dialog', { name: 'Add' }))
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(container.querySelector('.sheet-backdrop')!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('keeps Tab inside the sheet and gives focus back to its opener on close', async () => {
    const user = userEvent.setup()
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<AddSheet onPick={vi.fn()} onClose={vi.fn()} />)
    await user.tab()
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: 'New recipe' })).toHaveFocus()
    await user.tab()
    await user.tab()
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Scan barcode' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Add to list' })).toHaveFocus()
    unmount()
    expect(opener).toHaveFocus()
    opener.remove()
  })

  it('sends Shift+Tab to the last option when nothing in the sheet has focus', async () => {
    const user = userEvent.setup()
    render(<AddSheet onPick={vi.fn()} onClose={vi.fn()} />)
    ;(document.activeElement as HTMLElement).blur()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Add to list' })).toHaveFocus()
  })

  it('leaves focus with the field the picked screen focuses', async () => {
    function Host() {
      const [open, setOpen] = useState(true)
      return open ? (
        <AddSheet onPick={() => setOpen(false)} onClose={vi.fn()} />
      ) : (
        <input aria-label="Name" autoFocus />
      )
    }
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    render(<Host />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add item' }))
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    opener.remove()
  })
})
