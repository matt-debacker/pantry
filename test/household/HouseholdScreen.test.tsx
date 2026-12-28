import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { HouseholdScreen } from '../../src/household/HouseholdScreen'
import type {
  HouseholdSettingsClient,
  Invite,
} from '@shelftotable/core/household/householdSettingsClient'

const smiths = { id: 'h1', name: 'The Smiths' }
const invite: Invite = {
  id: 'i1',
  code: 'abc',
  createdBy: 'u2',
  invitedEmail: null,
  expiresAt: '2030-01-08T00:00:00Z',
}
const link = `${window.location.origin}/join/abc`

function fakeClient(overrides: Partial<HouseholdSettingsClient> = {}): HouseholdSettingsClient {
  return {
    members: vi.fn(async () => [
      { userId: 'u1', displayName: 'Alex' },
      { userId: 'u2', displayName: 'Sam' },
    ]),
    // No invites until one is created.
    invites: vi
      .fn<HouseholdSettingsClient['invites']>()
      .mockResolvedValueOnce([])
      .mockResolvedValue([invite]),
    createInvite: vi.fn(async () => invite),
    inviteByEmail: vi.fn(async (_, email) => ({ ...invite, invitedEmail: email })),
    cancelInvite: vi.fn(async () => {}),
    leave: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    subscribe: vi.fn(() => () => {}),
    ...overrides,
  }
}

function setup(client = fakeClient()) {
  const onLeft = vi.fn()
  const onRenamed = vi.fn()
  const onInviteCode = vi.fn()
  render(
    <HouseholdScreen
      household={smiths}
      userId="u1"
      client={client}
      onLeft={onLeft}
      onRenamed={onRenamed}
      onInviteCode={onInviteCode}
    />,
  )
  return { client, onLeft, onRenamed, onInviteCode, user: userEvent.setup() }
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share')
  vi.restoreAllMocks()
})

describe('HouseholdScreen', () => {
  it('takes a code or link to join a different household', async () => {
    const { onInviteCode, user } = setup()
    const input = screen.getByLabelText('Invite code or link')

    await user.type(input, 'nonsense')
    await user.click(screen.getByRole('button', { name: 'Join with invite' }))
    expect(screen.getByRole('alert')).toHaveTextContent("doesn't look like an invite")
    expect(onInviteCode).not.toHaveBeenCalled()

    await user.clear(input)
    await user.type(input, 'https://example.com/join/0123456789abcdef0123456789abcdef')
    await user.click(screen.getByRole('button', { name: 'Join with invite' }))
    expect(onInviteCode).toHaveBeenCalledWith('0123456789abcdef0123456789abcdef')
  })

  it('renames the household', async () => {
    const { client, onRenamed, user } = setup()
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    const input = screen.getByLabelText('Household name')
    await user.clear(input)
    await user.type(input, '  The Joneses ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(client.rename).toHaveBeenCalledWith('h1', 'The Joneses')
    expect(onRenamed).toHaveBeenCalled()
    expect(screen.queryByLabelText('Household name')).not.toBeInTheDocument()
  })

  it("doesn't save a blank name, and cancel keeps the old one", async () => {
    const { client, user } = setup()
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Household name'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name')
    expect(client.rename).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('heading', { name: 'The Smiths' })).toBeInTheDocument()
  })

  it('keeps the form open when renaming fails', async () => {
    const { user } = setup(
      fakeClient({ rename: vi.fn(async () => Promise.reject(new Error('Nope'))) }),
    )
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nope')
    expect(screen.getByLabelText('Household name')).toHaveValue('The Smiths')
  })

  it('lists members and marks the signed-in person', async () => {
    setup()
    expect(await screen.findByText('Alex (you)')).toBeInTheDocument()
    expect(screen.getByText('Sam')).toBeInTheDocument()
    expect(screen.getByText('S', { selector: '.avatar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove/i })).not.toBeInTheDocument()
  })

  it('invites someone by email and offers the code too', async () => {
    const pending = { ...invite, invitedEmail: 'fay@example.com' }
    const invites = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([pending])
    const { client, user } = setup(fakeClient({ invites }))
    await user.type(screen.getByLabelText('Invite by email'), ' fay@example.com ')
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(client.inviteByEmail).toHaveBeenCalledWith('h1', 'fay@example.com')
    expect(await screen.findByRole('status')).toHaveTextContent('Invited fay@example.com')
    expect(screen.getByText('abc')).toBeInTheDocument()
    expect(screen.getByLabelText('Invite by email')).toHaveValue('')
    // The pending invite says who it is for.
    expect(await screen.findByText('fay@example.com')).toBeInTheDocument()
  })

  it('asks for an email address when it is missing one', async () => {
    const { client, user } = setup()
    await user.type(screen.getByLabelText('Invite by email'), 'fay')
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an email address')
    expect(client.inviteByEmail).not.toHaveBeenCalled()
  })

  it('keeps the email when the invite is refused', async () => {
    const inviteByEmail = vi.fn(async () =>
      Promise.reject(new Error('They are already in your household')),
    )
    const { user } = setup(fakeClient({ inviteByEmail }))
    await user.type(screen.getByLabelText('Invite by email'), 'sam@example.com')
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already in your household')
    expect(screen.getByLabelText('Invite by email')).toHaveValue('sam@example.com')
  })

  it('shares a new invite with the share sheet', async () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    const { client, user } = setup()
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    expect(client.createInvite).toHaveBeenCalledWith('h1')
    expect(share).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Share' }))
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: link, text: expect.stringContaining('Invite code: abc') }),
    )
    expect(screen.getByText('abc')).toBeInTheDocument()
    expect(screen.queryByText('Code copied')).not.toBeInTheDocument()
  })

  it('does nothing more when the person closes the share sheet', async () => {
    const share = vi.fn(async () => {
      throw new DOMException('Share cancelled', 'AbortError')
    })
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    const { user } = setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    await user.click(screen.getByRole('button', { name: 'Share' }))
    expect(writeText).not.toHaveBeenCalled()
  })

  it('copies the code when the share sheet is not available', async () => {
    const { user } = setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    await user.click(screen.getByRole('button', { name: 'Share' }))
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(await screen.findByText('Code copied')).toBeInTheDocument()
  })

  it('copies the code from the panel and says where to enter it', async () => {
    const { user } = setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    expect(screen.getByText(/under “Have an invite\?”/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(await screen.findByText('Code copied')).toBeInTheDocument()
  })

  it('points to the code above when copying fails', async () => {
    const { user } = setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'))
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('Press and hold it above')
    const code = screen.getByText('abc')
    expect(code.compareDocumentPosition(status)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('hides a shown code once its invite is cancelled', async () => {
    const invites = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([invite])
    invites.mockResolvedValue([])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { user } = setup(fakeClient({ invites }))
    await user.click(screen.getByRole('button', { name: 'Create invite code' }))
    expect(await screen.findByText('abc')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Cancel invite' }))
    await vi.waitFor(() => expect(screen.queryByText('abc')).not.toBeInTheDocument())
  })

  it('cancels a pending invite after confirming', async () => {
    const client = fakeClient({ invites: vi.fn(async () => [invite]) })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    const { user } = setup(client)
    expect(await screen.findByText(/From Sam, expires/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel invite' }))
    expect(client.cancelInvite).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel invite' }))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(client.cancelInvite).toHaveBeenCalledWith('i1')
  })

  it('shares a pending invite again', async () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    const { user } = setup(fakeClient({ invites: vi.fn(async () => [invite]) }))
    await user.click(await screen.findByRole('button', { name: 'Share again' }))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: link }))
  })

  it("can't leave until members have loaded", async () => {
    setup(fakeClient({ members: vi.fn(async () => Promise.reject(new Error('Offline'))) }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(screen.getByRole('button', { name: 'Leave household' })).toBeDisabled()
  })

  it('floats a failed "Leave household" until it is dismissed, even after a reload', async () => {
    let reload = () => {}
    const client = fakeClient({
      leave: vi.fn(async () => Promise.reject(new Error('Offline'))),
      subscribe: vi.fn((_, onChange) => {
        reload = onChange
        return () => {}
      }),
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { onLeft, user } = setup(client)
    await screen.findByText('Sam')
    await user.click(screen.getByRole('button', { name: 'Leave household' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Offline')
    expect(alert.parentElement).toHaveClass('toast')
    expect(onLeft).not.toHaveBeenCalled()

    await act(async () => reload())
    expect(alert).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('counts members again before warning about leaving', async () => {
    const members = vi
      .fn()
      .mockResolvedValueOnce([
        { userId: 'u1', displayName: 'Alex' },
        { userId: 'u2', displayName: 'Sam' },
      ])
      .mockResolvedValue([{ userId: 'u1', displayName: 'Alex' }])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { user } = setup(fakeClient({ members }))
    await screen.findByText('Sam')
    await user.click(screen.getByRole('button', { name: 'Leave household' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('deletes this household'))
  })

  it("doesn't offer to leave when the member count can't be checked", async () => {
    const members = vi
      .fn()
      .mockResolvedValueOnce([{ userId: 'u1', displayName: 'Alex' }])
      .mockRejectedValue(new Error('Offline'))
    const confirm = vi.spyOn(window, 'confirm')
    const { user, client } = setup(fakeClient({ members }))
    await screen.findByText('Alex (you)')
    await user.click(screen.getByRole('button', { name: 'Leave household' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(confirm).not.toHaveBeenCalled()
    expect(client.leave).not.toHaveBeenCalled()
  })

  it('warns the last member that leaving deletes the household', async () => {
    const client = fakeClient({
      members: vi.fn(async () => [{ userId: 'u1', displayName: 'Alex' }]),
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { user, onLeft } = setup(client)
    await screen.findByText('Alex (you)')
    await user.click(screen.getByRole('button', { name: 'Leave household' }))
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('deletes this household and all its items'),
    )
    expect(client.leave).toHaveBeenCalledWith('h1')
    expect(onLeft).toHaveBeenCalled()
  })

  it('reloads members when a change arrives', async () => {
    const client = fakeClient()
    setup(client)
    await screen.findByText('Alex (you)')
    const onChange = vi.mocked(client.subscribe).mock.calls[0][1]
    onChange()
    await vi.waitFor(() => expect(client.members).toHaveBeenCalledTimes(2))
  })
})
