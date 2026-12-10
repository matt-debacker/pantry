import { render, screen } from '@testing-library/react'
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
