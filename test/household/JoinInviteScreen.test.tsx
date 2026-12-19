import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { JoinInviteScreen } from '../../src/household/JoinInviteScreen'
import type { InviteClient, InvitePreview } from '@shelftotable/core/household/inviteClient'

const valid: InvitePreview = {
  householdName: 'The Joneses',
  invitedBy: 'Sam',
  status: 'valid',
  alreadyMember: false,
  currentHouseholdName: null,
}

function fakeInvites(preview: InvitePreview | null, overrides: Partial<InviteClient> = {}) {
  return {
    preview: vi.fn(async () => preview),
    accept: vi.fn(async () => ({ id: 'h2', name: 'The Joneses' })),
    ...overrides,
  }
}

function renderScreen(invites: InviteClient) {
  const onDone = vi.fn()
  render(<JoinInviteScreen invites={invites} code="abc" onDone={onDone} />)
  return onDone
}

describe('JoinInviteScreen', () => {
  it('asks to join the household and joins on confirm', async () => {
    const invites = fakeInvites(valid)
    const onDone = renderScreen(invites)
    expect(screen.getByText('Loading your invite…')).toBeInTheDocument()

    expect(await screen.findByRole('heading', { name: 'Join The Joneses?' })).toBeInTheDocument()
    expect(screen.getByText('Invited by Sam')).toBeInTheDocument()
    expect(screen.queryByText(/You'll leave/)).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Join' }))
    expect(invites.accept).toHaveBeenCalledWith('abc')
    expect(onDone).toHaveBeenCalled()
  })

  it('warns about leaving the current household', async () => {
    renderScreen(fakeInvites({ ...valid, currentHouseholdName: 'The Smiths' }))
    expect(
      await screen.findByText(
        "You'll leave The Smiths and join The Joneses. If you're the only member of The Smiths, it and its items will be deleted.",
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ['used', 'This invite link has already been used.'],
    ['cancelled', 'This invite link was cancelled.'],
    ['expired', 'This invite link has expired.'],
  ] as const)('explains a %s invite and continues', async (status, text) => {
    const onDone = renderScreen(fakeInvites({ ...valid, status }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Continue' }))
    expect(onDone).toHaveBeenCalled()
  })

  it('explains an unknown code', async () => {
    renderScreen(fakeInvites(null))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This invite link isn't valid. Ask for a new one.",
    )
  })

  it('skips the screen when the person is already a member', async () => {
    const onDone = renderScreen(fakeInvites({ ...valid, alreadyMember: true }))
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('shows a join error and allows another try', async () => {
    const accept = vi
      .fn()
      .mockRejectedValueOnce(new Error('This invite link has expired'))
      .mockResolvedValueOnce({ id: 'h2', name: 'The Joneses' })
    const onDone = renderScreen(fakeInvites(valid, { accept }))
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Join' }))
    expect(screen.getByRole('alert')).toHaveTextContent('This invite link has expired')
    expect(onDone).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(onDone).toHaveBeenCalled()
  })

  it('shows a load error and loads again on "Try again"', async () => {
    const preview = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(valid)
    renderScreen(fakeInvites(valid, { preview }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Join The Joneses?' })).toBeInTheDocument()
  })

  it('continues without joining on "Not now"', async () => {
    const invites = fakeInvites(valid)
    const onDone = renderScreen(invites)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Not now' }))
    expect(onDone).toHaveBeenCalled()
    expect(invites.accept).not.toHaveBeenCalled()
  })
})
