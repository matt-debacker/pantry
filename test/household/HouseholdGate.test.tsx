import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { HouseholdGate } from '../../src/household/HouseholdGate'
import type { HouseholdClient } from '@shelftotable/core/household/householdClient'

const smiths = { id: 'h1', name: 'The Smiths' }

function fakeHouseholds(overrides: Partial<HouseholdClient> = {}): HouseholdClient {
  return {
    current: vi.fn(async () => null),
    create: vi.fn(async (name: string) => ({ id: 'h1', name })),
    ...overrides,
  }
}

const renderGate = (households: HouseholdClient) =>
  render(
    <HouseholdGate households={households}>
      {(household) => <p>Inventory for {household.name}</p>}
    </HouseholdGate>,
  )

describe('HouseholdGate', () => {
  it('goes straight to the app when the person already has a household', async () => {
    renderGate(fakeHouseholds({ current: vi.fn(async () => smiths) }))
    expect(await screen.findByText('Inventory for The Smiths')).toBeInTheDocument()
  })

  it('asks for a name on first sign-in, then opens the new household', async () => {
    const households = fakeHouseholds()
    const user = userEvent.setup()
    renderGate(households)

    await user.type(await screen.findByLabelText('Household name'), '  The Smiths ')
    await user.click(screen.getByRole('button', { name: 'Create household' }))

    expect(households.create).toHaveBeenCalledWith('The Smiths')
    expect(await screen.findByText('Inventory for The Smiths')).toBeInTheDocument()
  })

  it('keeps the form open and shows the error when creating fails', async () => {
    const households = fakeHouseholds({
      create: vi.fn(async () => {
        throw new Error('You already belong to a household')
      }),
    })
    const user = userEvent.setup()
    renderGate(households)

    await user.type(await screen.findByLabelText('Household name'), 'Home')
    await user.click(screen.getByRole('button', { name: 'Create household' }))

    expect(screen.getByRole('alert')).toHaveTextContent('You already belong to a household')
    expect(screen.getByRole('button', { name: 'Create household' })).toBeEnabled()
  })

  it('does not allow a blank name', async () => {
    renderGate(fakeHouseholds())
    expect(await screen.findByRole('button', { name: 'Create household' })).toBeDisabled()
  })

  it('shows an error when the household cannot be loaded, and can try again', async () => {
    const current = vi
      .fn<HouseholdClient['current']>()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(smiths)
    const user = userEvent.setup()
    renderGate(fakeHouseholds({ current }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Inventory for The Smiths')).toBeInTheDocument()
  })

  it('keeps the household when a background re-check fails', async () => {
    const current = vi.fn<HouseholdClient['current']>().mockResolvedValueOnce(smiths)
    current.mockRejectedValue(new Error('Offline'))
    renderGate(fakeHouseholds({ current }))

    await screen.findByText('Inventory for The Smiths')
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(current).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Inventory for The Smiths')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error when a re-check the person asked for fails', async () => {
    const current = vi.fn<HouseholdClient['current']>().mockResolvedValueOnce(smiths)
    current.mockRejectedValue(new Error('Offline'))
    render(
      <HouseholdGate households={fakeHouseholds({ current })}>
        {(household, recheck) => (
          <button type="button" onClick={recheck}>
            Leave {household.name}
          </button>
        )}
      </HouseholdGate>,
    )
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Leave The Smiths' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  })

  it('re-checks membership when the app regains focus', async () => {
    const current = vi.fn<HouseholdClient['current']>().mockResolvedValueOnce(smiths)
    current.mockResolvedValue(null)
    renderGate(fakeHouseholds({ current }))

    await screen.findByText('Inventory for The Smiths')
    window.dispatchEvent(new Event('focus'))
    expect(await screen.findByLabelText('Household name')).toBeInTheDocument()
  })

  it('shows the create screen when membership disappears on another device', async () => {
    let onChange = () => {}
    const current = vi.fn<HouseholdClient['current']>().mockResolvedValueOnce(smiths)
    current.mockResolvedValue(null)
    const subscribe = vi.fn((cb: () => void) => {
      onChange = cb
      return () => {}
    })
    renderGate(fakeHouseholds({ current, subscribe }))

    await screen.findByText('Inventory for The Smiths')
    onChange()
    expect(await screen.findByLabelText('Household name')).toBeInTheDocument()
  })

  it('lets someone without a household join with a pasted invite code or link', async () => {
    const onInviteCode = vi.fn()
    const user = userEvent.setup()
    const code = 'b'.repeat(32)
    render(
      <HouseholdGate households={fakeHouseholds()} onInviteCode={onInviteCode}>
        {() => null}
      </HouseholdGate>,
    )
    const box = await screen.findByLabelText('Invite code or link')

    await user.type(box, 'not an invite')
    await user.click(screen.getByRole('button', { name: 'Join with invite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("doesn't look like")
    expect(onInviteCode).not.toHaveBeenCalled()

    await user.clear(box)
    await user.type(box, `shelftotable://join/${code}`)
    await user.click(screen.getByRole('button', { name: 'Join with invite' }))
    expect(onInviteCode).toHaveBeenCalledWith(code)
  })

  it('hides the invite box when nothing can handle a code', async () => {
    renderGate(fakeHouseholds())
    await screen.findByLabelText('Household name')
    expect(screen.queryByLabelText('Invite code or link')).not.toBeInTheDocument()
  })
})
