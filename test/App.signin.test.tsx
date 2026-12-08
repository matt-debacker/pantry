import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import App from '../src/App'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(() => Promise.reject(new Error('Storage unavailable'))),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

describe('App with Supabase configured', () => {
  afterEach(() => localStorage.clear())

  it('still shows the sign-in screen when the stored session cannot be read', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('asks a signed-out person with an invite link to sign in first', async () => {
    window.history.replaceState(null, '', '/join/abc123')
    render(<App />)
    expect(await screen.findByText('Sign in to accept your household invite.')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })
})
