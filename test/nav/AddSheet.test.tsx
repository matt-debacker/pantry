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
  it("lists the current tab's actions first and the rest under Also", () => {
    render(<AddSheet tab="recipes" onPick={vi.fn()} onClose={vi.fn()} />)
    const [here, also] = screen.getAllByRole('list')
    expect(options(here)).toEqual(['New recipe', 'Import from link', 'Import from photo'])
    expect(options(also)).toEqual(['Scan barcode', 'Add item', 'Add to list'])
  })

  it('shows every action in one list on a tab with none of its own', () => {
    render(<AddSheet tab="household" onPick={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getAllByRole('list')).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: 'Also' })).not.toBeInTheDocument()
  })

  it('reports the picked action and focuses the first option', async () => {
    const onPick = vi.fn()
    render(<AddSheet tab="pantry" onPick={onPick} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Scan barcode' })).toHaveFocus()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add item' }))
    expect(onPick).toHaveBeenCalledWith('item', 'pantry')
  })

  it('closes on Escape and on a tap outside the sheet, but not inside it', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    const { container } = render(<AddSheet tab="pantry" onPick={vi.fn()} onClose={onClose} />)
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
    const { unmount } = render(<AddSheet tab="pantry" onPick={vi.fn()} onClose={vi.fn()} />)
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
    render(<AddSheet tab="pantry" onPick={vi.fn()} onClose={vi.fn()} />)
    ;(document.activeElement as HTMLElement).blur()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Add to list' })).toHaveFocus()
  })

  it('leaves focus with the field the picked screen focuses', async () => {
    function Host() {
      const [open, setOpen] = useState(true)
      return open ? (
        <AddSheet tab="pantry" onPick={() => setOpen(false)} onClose={vi.fn()} />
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
