import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { NotificationsBlockedError } from '../../src/digest/browserPush'
import { DigestSettingsSection } from '../../src/digest/DigestSettingsSection'
import type { DigestClient, DigestSettings } from '../../src/digest/digestClient'

const browser = vi.hoisted(() => ({
  subscribed: false,
  subscribeThisBrowser: vi.fn(),
}))
vi.mock('../../src/digest/browserPush', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/digest/browserPush')>()),
  isThisBrowserSubscribed: async () => browser.subscribed,
  subscribeThisBrowser: browser.subscribeThisBrowser,
}))

const here = { endpoint: 'https://push.example/1', p256dh: 'key', auth: 'secret' }
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

function fakeClient(saved: DigestSettings | null = null): DigestClient {
  return {
    settings: vi.fn(async () => saved),
    save: vi.fn(async () => {}),
    savePushSubscription: vi.fn(async () => {}),
  }
}

function setup(client = fakeClient(), support: 'ready' | 'install' = 'ready') {
  render(<DigestSettingsSection client={client} support={support} />)
  return { client, user: userEvent.setup() }
}

beforeEach(() => {
  browser.subscribed = false
  browser.subscribeThisBrowser.mockReset().mockResolvedValue(here)
})

describe('DigestSettingsSection', () => {
  it('turns the digest on: subscribes this browser, then saves 8 AM in the local time zone', async () => {
    const { client, user } = setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(client.savePushSubscription).toHaveBeenCalledWith(here)
    expect(client.save).toHaveBeenCalledWith({ enabled: true, sendHour: 8, timeZone: zone })
    expect(await screen.findByRole('status')).toHaveTextContent('arrives around 8')
    expect(screen.getByRole('combobox', { name: 'Time' })).toHaveValue('8')
  })

  it('changes the hour and turns the digest off', async () => {
    browser.subscribed = true
    const { client, user } = setup(fakeClient({ enabled: true, sendHour: 8, timeZone: 'UTC' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Time' }), '18')
    expect(client.save).toHaveBeenLastCalledWith({ enabled: true, sendHour: 18, timeZone: zone })
    await user.click(screen.getByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(client.save).toHaveBeenLastCalledWith({ enabled: false, sendHour: 18, timeZone: zone })
    expect(screen.queryByRole('combobox', { name: 'Time' })).not.toBeInTheDocument()
    expect(browser.subscribeThisBrowser).not.toHaveBeenCalled()
  })

  it('offers to add this device when the digest is on elsewhere', async () => {
    const { client, user } = setup(fakeClient({ enabled: true, sendHour: 7, timeZone: zone }))
    await user.click(await screen.findByRole('button', { name: 'Also notify this device' }))
    expect(client.savePushSubscription).toHaveBeenCalledWith(here)
    expect(
      screen.queryByRole('button', { name: 'Also notify this device' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the digest off and explains when notifications are blocked', async () => {
    browser.subscribeThisBrowser.mockRejectedValue(new NotificationsBlockedError())
    const { client, user } = setup()
    const toggle = await screen.findByRole('checkbox', { name: 'Send me a daily digest' })
    await user.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications are blocked')
    expect(client.save).not.toHaveBeenCalled()
    expect(toggle).not.toBeChecked()
  })

  it('asks iPhone users to add Pantry to the Home Screen before turning it on', async () => {
    setup(fakeClient(), 'install')
    expect(await screen.findByText(/add Pantry to your Home Screen/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Send me a daily digest' })).toBeDisabled()
  })
})
