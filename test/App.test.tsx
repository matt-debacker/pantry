import { render, screen } from '@testing-library/react'
import App from '../src/App'

describe('App', () => {
  it('renders the app heading', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Pantry' })).toBeInTheDocument()
  })
})
