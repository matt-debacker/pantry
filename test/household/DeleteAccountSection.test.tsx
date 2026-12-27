import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { HouseholdShare } from '@shelftotable/core/household/accountClient'
import { DeleteAccountSection } from '../../src/household/DeleteAccountSection'

type Props = Parameters<typeof DeleteAccountSection>[0]

async function openPanel(share: HouseholdShare, props: Partial<Props> = {}) {
  const client = {
    householdShare: vi.fn(async () => share),
    deleteAccount: vi.fn(async () => ({ deleted: true as const, appleAccessLeft: false })),
  }
  const onDeleted = vi.fn()
  const user = userEvent.setup()
  render(
    <DeleteAccountSection
      client={client}
      userId="u1"
      household={{ id: 'h1', name: 'The Smiths' }}
      onDeleted={onDeleted}
      {...props}
    />,
  )
  await user.click(screen.getByRole('button', { name: 'Delete account' }))
  const confirm = await screen.findByRole('button', { name: 'Delete my account' })
  return { client, onDeleted, user, confirm }
}

describe('DeleteAccountSection', () => {
  it('says the household goes too when nobody else is in it', async () => {
    const { client, confirm, user, onDeleted } = await openPanel({ shared: false, ownRecipes: 3 })
    expect(screen.getByText(/only member of/)).toHaveTextContent('The Smiths')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(client.deleteAccount).not.toHaveBeenCalled()

    await user.click(confirm)
    expect(client.deleteAccount).toHaveBeenCalledWith({ alsoRecipes: false, appleCode: undefined })
    expect(onDeleted).toHaveBeenCalledWith({ deleted: true, appleAccessLeft: false })
  })

  it('says what stays with a shared household, and can take recipes along', async () => {
    const { client, confirm, user } = await openPanel({ shared: true, ownRecipes: 3 })
    expect(screen.getByText(/stays for its other members/)).toHaveTextContent('without your name')
    const box = screen.getByRole('checkbox', { name: /Also delete recipes I added \(3\)/ })
    expect(box).not.toBeChecked()

    await user.click(box)
    await user.click(confirm)
    expect(client.deleteAccount).toHaveBeenCalledWith({ alsoRecipes: true, appleCode: undefined })
  })

  it('leaves out the recipes option when they added none', async () => {
    await openPanel({ shared: true, ownRecipes: 0 })
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('works without a household', async () => {
    const { client } = await openPanel({ shared: false, ownRecipes: 0 }, { household: null })
    expect(client.householdShare).not.toHaveBeenCalled()
    expect(screen.queryByText(/only member/)).not.toBeInTheDocument()
  })

  it('can be backed out of', async () => {
    const { client, user } = await openPanel({ shared: false, ownRecipes: 0 })
    await user.click(screen.getByRole('button', { name: 'Keep my account' }))
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(client.deleteAccount).not.toHaveBeenCalled()
  })

  it("sends the code from Apple's sheet", async () => {
    const askApple = async () => ({ identityToken: 't', nonce: 'n', authorizationCode: 'code' })
    const { client, confirm, user } = await openPanel(
      { shared: false, ownRecipes: 0 },
      { askApple },
    )
    await user.click(confirm)
    expect(client.deleteAccount).toHaveBeenCalledWith({ alsoRecipes: false, appleCode: 'code' })
  })

  it("deletes nothing when Apple's sheet is closed", async () => {
    const askApple = async () => null
    const { client, confirm, user } = await openPanel(
      { shared: false, ownRecipes: 0 },
      { askApple },
    )
    await user.click(confirm)
    expect(client.deleteAccount).not.toHaveBeenCalled()
    expect(confirm).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows an error and lets them try again', async () => {
    const { client, confirm, user, onDeleted } = await openPanel({ shared: false, ownRecipes: 0 })
    client.deleteAccount.mockRejectedValueOnce(new Error('Could not delete your account.'))
    await user.click(confirm)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not delete your account.')
    expect(onDeleted).not.toHaveBeenCalled()

    await user.click(confirm)
    expect(onDeleted).toHaveBeenCalled()
  })
})
