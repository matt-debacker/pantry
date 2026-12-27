import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DigestSettingsSection } from '../../src/digest/DigestSettingsSection'
import { registerPhoneIfDigestIsOn } from '../../src/digest/registerPhone'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'

const push = vi.hoisted(() => ({ register: vi.fn() }))
vi.mock('../../src/platform', () => ({ platform: { nativePush: push } }))

const on: DigestSettings = { enabled: true, sendHour: 8, timeZone: 'UTC' }
const blocked = new Error('Notifications are blocked for Shelf To Table.')

function fakeClient(saved: DigestSettings | null = null): DigestClient {
  return {
    settings: vi.fn(async () => saved),
    save: vi.fn(async () => {}),
    savePushSubscription: vi.fn(async () => {}),
    saveDeviceToken: vi.fn(async () => {}),
  }
}

beforeEach(() => {
  push.register.mockReset().mockResolvedValue('device-token')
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

describe('registerPhoneIfDigestIsOn', () => {
  it('saves the phone to the account that has the digest on', async () => {
    const client = fakeClient(on)
    await registerPhoneIfDigestIsOn(client)
    expect(client.saveDeviceToken).toHaveBeenCalledWith('device-token')
  })

  it.each([[null], [{ ...on, enabled: false }]])(
    'asks for nothing when the digest is off (%o)',
    async (saved) => {
      const client = fakeClient(saved)
      await registerPhoneIfDigestIsOn(client)
      expect(push.register).not.toHaveBeenCalled()
      expect(client.saveDeviceToken).not.toHaveBeenCalled()
    },
  )
})
