import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DigestSettingsSection } from '../../src/digest/DigestSettingsSection'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

function fakeClient(saved: DigestSettings | null = null): DigestClient {
  return {
    settings: vi.fn(async () => saved),
    save: vi.fn(async () => {}),
    saveDeviceToken: vi.fn(async () => {}),
    removeDeviceToken: vi.fn(async () => {}),
  }
}

function setup(client = fakeClient()) {
  render(<DigestSettingsSection client={client} />)
  return { client, user: userEvent.setup() }
}

describe('DigestSettingsSection in a browser', () => {
  it('turns the digest on at 8 AM in the local time zone, with no phone to sign up', async () => {
    const { client, user } = setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(client.saveDeviceToken).not.toHaveBeenCalled()
    expect(client.save).toHaveBeenCalledWith({ enabled: true, sendHour: 8, timeZone: zone })
    expect(await screen.findByRole('status')).toHaveTextContent(
      /^Your digest arrives around 8.AM, on days something is expiring\.$/,
    )
    expect(screen.getByRole('combobox', { name: 'Digest time' })).toHaveValue('8')
  })

  it('changes the hour and turns the digest off', async () => {
    const { client, user } = setup(fakeClient({ enabled: true, sendHour: 8, timeZone: 'UTC' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Digest time' }), '18')
    expect(client.save).toHaveBeenLastCalledWith({ enabled: true, sendHour: 18, timeZone: zone })
    await user.click(screen.getByRole('checkbox', { name: 'Send me a daily digest' }))
    expect(client.save).toHaveBeenLastCalledWith({ enabled: false, sendHour: 18, timeZone: zone })
    expect(screen.queryByRole('combobox', { name: 'Digest time' })).not.toBeInTheDocument()
  })

  it('keeps the digest off when saving fails', async () => {
    const client = fakeClient()
    vi.mocked(client.save).mockRejectedValue(new Error('Network down'))
    const { user } = setup(client)
    const toggle = await screen.findByRole('checkbox', { name: 'Send me a daily digest' })
    await user.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    expect(toggle).not.toBeChecked()
  })

  it('offers to try again when the settings would not load', async () => {
    const client = fakeClient()
    vi.mocked(client.settings).mockRejectedValueOnce(new Error('Offline'))
    const { user } = setup(client)
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('checkbox', { name: 'Send me a daily digest' })).toBeEnabled()
  })
})
