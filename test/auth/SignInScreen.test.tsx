import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { AuthClient } from '../../src/auth/authClient'
import { SignInScreen } from '../../src/auth/SignInScreen'
import { platform } from '../../src/platform'

function fakeAuth(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    sendEmailLink: vi.fn(async () => {}),
    verifyEmailCode: vi.fn(async () => {}),
    signInWithGoogle: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    ...overrides,
  }
}

describe('SignInScreen', () => {
  afterEach(() => {
    platform.offersEmailAndGoogle = true
  })

  it('emails a link, then signs in with the typed code', async () => {
    const auth = fakeAuth()
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    await user.type(screen.getByLabelText('Email'), ' sam@example.com ')
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))

    expect(auth.sendEmailLink).toHaveBeenCalledWith('sam@example.com')
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.verifyEmailCode).toHaveBeenCalledWith('sam@example.com', '123456')
  })

  it('shows an error when the code is wrong', async () => {
    const auth = fakeAuth({
      verifyEmailCode: vi.fn(async () => {
        throw new Error('Token has expired or is invalid')
      }),
    })
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    await user.type(screen.getByLabelText('Email'), 'sam@example.com')
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
    await user.type(screen.getByLabelText('Code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Token has expired or is invalid')
  })

  it('lets you go back and use a different email', async () => {
    const user = userEvent.setup()
    render(<SignInScreen auth={fakeAuth()} />)

    await user.type(screen.getByLabelText('Email'), 'sam@example.com')
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
    await user.click(screen.getByRole('button', { name: 'Use a different email' }))

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('stays on the form when the email cannot be sent', async () => {
    const auth = fakeAuth({
      sendEmailLink: vi.fn(async () => {
        throw new Error('Email rate limit exceeded')
      }),
    })
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    await user.type(screen.getByLabelText('Email'), 'sam@example.com')
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Email rate limit exceeded')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('starts Google sign-in', async () => {
    const auth = fakeAuth()
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    await user.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(auth.signInWithGoogle).toHaveBeenCalled()
  })

  it('offers Apple only where it is available', () => {
    render(<SignInScreen auth={fakeAuth()} />)
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).not.toBeInTheDocument()
  })

  it('shows only Apple when email and Google are off', async () => {
    platform.offersEmailAndGoogle = false
    const auth = fakeAuth({ signInWithApple: vi.fn(async () => {}) })
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(screen.queryByText('or')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Continue with Apple' }))
    expect(auth.signInWithApple).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so when Apple sign-in fails', async () => {
    const auth = fakeAuth({
      signInWithApple: vi.fn(async () => {
        throw new Error("Sign in with Apple didn't work. Try again.")
      }),
    })
    const user = userEvent.setup()
    render(<SignInScreen auth={auth} />)

    await user.click(screen.getByRole('button', { name: 'Continue with Apple' }))
    expect(screen.getByRole('alert')).toHaveTextContent("Sign in with Apple didn't work")
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
  })
})
