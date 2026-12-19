import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DigestSettingsSection } from '../../src/digest/DigestSettingsSection'
import type { DigestClient } from '@shelftotable/core/digest/digestClient'

const push = vi.hoisted(() => ({
  register: vi.fn(async () => 'device-token'),
  isEnabled: vi.fn(async () => false),
}))
vi.mock('../../src/platform', () => ({ platform: { nativePush: push } }))

function fakeClient(): DigestClient {
  return {
    settings: vi.fn(async () => null),
    save: vi.fn(async () => {}),
    savePushSubscription: vi.fn(async () => {}),
    saveDeviceToken: vi.fn(async () => {}),
  }
}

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
    push.register.mockRejectedValueOnce(new Error('Notifications are blocked for Shelf To Table.'))
    const client = fakeClient()
    render(<DigestSettingsSection client={client} support="ready" />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('blocked')
    expect(client.save).not.toHaveBeenCalled()
  })
})
