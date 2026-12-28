import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from '../src/App'

// The real scanner needs a camera.
vi.mock('../src/barcode/ScannerScreen', () => ({
  ScannerScreen: () => <p>Fake scanner</p>,
}))

describe('App', () => {
  it('renders the app heading', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Pantry' })).toBeInTheDocument()
  })
})

describe('App sections', () => {
  it('switches between Pantry and Recipes', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByRole('heading', { name: 'Recipes' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    expect(screen.queryByRole('heading', { name: 'Recipes' })).not.toBeInTheDocument()
  })
})

describe('App tab bar', () => {
  it('marks the current tab and has no Household tab without a household', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    expect(within(nav).getByRole('button', { name: 'Pantry' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).queryByRole('button', { name: 'Household' })).not.toBeInTheDocument()
    await user.click(within(nav).getByRole('button', { name: 'Recipes' }))
    expect(within(nav).getByRole('button', { name: 'Recipes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('opens the add item form from the Add sheet, and not again after switching tabs', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', { name: 'Add item' }),
    )
    expect(screen.queryByRole('dialog', { name: 'Add' })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Add item' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Recipes' }))
    await user.click(screen.getByRole('button', { name: 'Pantry' }))
    expect(await screen.findByRole('heading', { name: 'Your pantry is empty' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add item' })).not.toBeInTheDocument()
  })

  it('opens the shopping list with its field focused from the Add sheet', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Add to list' }))
    expect(screen.getByRole('button', { name: 'Shopping' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    expect(await screen.findByLabelText('Item to buy')).toHaveFocus()
  })

  it('opens the new recipe form from the Add sheet', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'New recipe' }))
    expect(screen.getByRole('button', { name: 'Recipes' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByLabelText('Title')).toBeInTheDocument()
  })

  it('opens the scanner from the Add sheet and keeps a half-filled add form on a second pick', async () => {
    window.localStorage.clear()
    render(<App />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', {
        name: 'Scan barcode',
      }),
    )
    expect(await screen.findByText('Fake scanner')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Add' })).getByRole('button', { name: 'Add item' }),
    )
    await user.type(await screen.findByLabelText('Name'), 'Oats')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const sheet = screen.getByRole('dialog', { name: 'Add' })
    await user.click(within(sheet).getByRole('button', { name: 'Add item' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Oats')
  })
})
