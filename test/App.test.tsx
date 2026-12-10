import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../src/App'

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
})
