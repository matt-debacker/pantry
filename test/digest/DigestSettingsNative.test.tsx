import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DigestSettingsSection } from '../../src/digest/DigestSettingsSection'
import { forgetPhone, registerPhoneIfWanted, silencePhone } from '../../src/digest/registerPhone'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'

const push = vi.hoisted(() => ({
  register: vi.fn(),
  unregister: vi.fn(),
  permission: vi.fn(),
}))
vi.mock('../../src/platform', () => ({
  platform: { nativePush: push, storage: () => window.localStorage },
}))

const on: DigestSettings = { enabled: true, sendHour: 8, timeZone: 'UTC' }
const blocked = new Error('Notifications are blocked for Shelf To Table.')

function fakeClient(saved: DigestSettings | null = null): DigestClient {
  return {
    settings: vi.fn(async () => saved),
    save: vi.fn(async () => {}),
    savePushSubscription: vi.fn(async () => {}),
    saveDeviceToken: vi.fn(async () => {}),
    removeDeviceToken: vi.fn(async () => {}),
  }
}

beforeEach(() => {
  window.localStorage.clear()
  push.register.mockReset().mockResolvedValue('device-token')
  push.permission.mockReset().mockResolvedValue('prompt')
})

describe('DigestSettingsSection in the iOS app', () => {
  it('saves the phone’s push token instead of a browser subscription', async () => {
    const client = fakeClient()
    render(<DigestSettingsSection client={client} support="ready" />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token')
    expect(client.savePushSubscription).not.toHaveBeenCalled()
    expect(client.save).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }))
  })

  it('shows the blocked message when the person says no', async () => {
    push.register.mockRejectedValueOnce(blocked)
    const client = fakeClient()
    render(<DigestSettingsSection client={client} support="ready" />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('blocked')
    expect(client.save).not.toHaveBeenCalled()
  })

  it('leaves the phone alone while the digest is off', async () => {
    const client = fakeClient({ ...on, enabled: false })
    render(<DigestSettingsSection client={client} support="ready" />)
    await screen.findByRole('checkbox', { name: 'Send me a daily digest' })
    expect(push.register).not.toHaveBeenCalled()
  })

  it('saves the phone by itself when the digest is already on, with no extra button', async () => {
    const client = fakeClient(on)
    render(<DigestSettingsSection client={client} support="ready" />)
    await waitFor(() => expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token'))
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says notifications are blocked while the digest is on, until they are allowed', async () => {
    push.register.mockRejectedValueOnce(blocked)
    const client = fakeClient(on)
    render(<DigestSettingsSection client={client} support="ready" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('blocked')
    expect(screen.getByRole('checkbox', { name: 'Send me a daily digest' })).toBeChecked()
    // Back from the phone's Settings, where they allowed notifications.
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token')
    // Nothing left to fix, so coming back again doesn't bother Apple.
    fireEvent(document, new Event('visibilitychange'))
    expect(push.register).toHaveBeenCalledTimes(2)
  })

  it('keeps saying notifications are blocked when something else also fails', async () => {
    push.register.mockRejectedValueOnce(blocked)
    const client = fakeClient(on)
    vi.mocked(client.save).mockRejectedValue(new Error('Network down'))
    render(<DigestSettingsSection client={client} support="ready" />)
    await screen.findByText(/blocked/)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Time' }), '18')
    expect(await screen.findByText(/Network down/)).toBeInTheDocument()
    expect(screen.getByText(/blocked/)).toBeInTheDocument()
  })
})

describe('registerPhoneIfWanted', () => {
  it('saves the phone to the account that has the digest on', async () => {
    const client = fakeClient(on)
    await registerPhoneIfWanted(client)
    expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token')
  })

  it.each([[null], [{ ...on, enabled: false }]])(
    'asks for nothing when the digest is off and iOS hasn’t asked yet (%o)',
    async (saved) => {
      const client = fakeClient(saved)
      await registerPhoneIfWanted(client)
      expect(push.register).not.toHaveBeenCalled()
      expect(client.saveDeviceToken).not.toHaveBeenCalled()
    },
  )
})

describe('registerPhoneIfWanted, once the phone allows notifications', () => {
  it('saves the phone for invites, even with the digest off', async () => {
    push.permission.mockResolvedValue('granted')
    const client = fakeClient(null)
    await registerPhoneIfWanted(client)
    expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token')
  })
})

describe('signing out', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('takes the phone it saved off the account, once', async () => {
    const client = fakeClient(on)
    await registerPhoneIfWanted(client)
    await forgetPhone(client)
    await forgetPhone(client)
    expect(client.removeDeviceToken).toHaveBeenCalledTimes(1)
    expect(client.removeDeviceToken).toHaveBeenCalledWith('device-token')
  })

  it('has nothing to remove on a phone that was never saved', async () => {
    const client = fakeClient(on)
    await forgetPhone(client)
    expect(client.removeDeviceToken).not.toHaveBeenCalled()
  })

  it('carries on when the server can’t be reached or doesn’t answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = fakeClient(on)
    await registerPhoneIfWanted(client)
    vi.mocked(client.removeDeviceToken).mockRejectedValueOnce(new Error('offline'))
    await expect(forgetPhone(client)).resolves.toBeUndefined()

    vi.useFakeTimers()
    vi.mocked(client.removeDeviceToken).mockReturnValueOnce(new Promise(() => {}))
    const waiting = forgetPhone(client)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(waiting).resolves.toBeUndefined()
  })

  it('turns notifications off on the phone, and carries on if that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    push.unregister.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'))
    await silencePhone()
    await expect(silencePhone()).resolves.toBeUndefined()
    expect(push.unregister).toHaveBeenCalledTimes(2)
  })
})
