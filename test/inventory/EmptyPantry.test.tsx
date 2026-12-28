import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import type { ScanReceipt } from '../../src/receipts/ReceiptScan'
import { ScreenWithAdd } from './ScreenWithAdd'

async function open({ on = true, canScan = true } = {}) {
  window.localStorage.clear()
  const suggest = {
    isOn: vi.fn(async () => on),
    setOn: vi.fn(async () => {}),
    suggest: vi.fn<SuggestClient['suggest']>(),
  }
  render(
    <ScreenWithAdd
      store={new LocalInventoryStore(window.localStorage, 'test')}
      scanReceipt={canScan ? vi.fn<ScanReceipt>() : undefined}
      suggest={suggest}
    />,
  )
  const heading = await screen.findByRole('heading', { name: 'Your pantry is empty' })
  const pantry = within(screen.getByRole('region', { name: 'Inventory' }))
  return { heading, pantry, suggest, user: userEvent.setup() }
}

type Pantry = Awaited<ReturnType<typeof open>>['pantry']
const names = (pantry: Pantry) => pantry.getAllByRole('button').map((button) => button.textContent)

describe('An empty pantry', () => {
  it('offers the three ways to add food, with no search or filters', async () => {
    const { pantry } = await open()
    await pantry.findByRole('button', { name: 'Scan receipt' })
    expect(names(pantry)).toEqual(['Scan barcode', 'Scan receipt', 'Add item'])
    expect(pantry.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(pantry.queryByRole('group', { name: 'Filter by location' })).not.toBeInTheDocument()
  })

  it('leaves out Scan receipt when the household has AI off', async () => {
    const { pantry, suggest } = await open({ on: false })
    await vi.waitFor(() => expect(suggest.isOn).toHaveBeenCalled())
    expect(names(pantry)).toEqual(['Scan barcode', 'Add item'])
  })

  it('leaves out Scan receipt where receipts cannot be read', async () => {
    const { pantry, suggest } = await open({ canScan: false })
    await vi.waitFor(() => expect(suggest.isOn).toHaveBeenCalled())
    expect(names(pantry)).toEqual(['Scan barcode', 'Add item'])
  })

  it('opens the add form, and shows search once there is food', async () => {
    const { pantry, user } = await open()
    await user.click(pantry.getByRole('button', { name: 'Add item' }))
    const form = within(screen.getByRole('dialog', { name: 'Add item' }))
    await user.type(form.getByLabelText('Name'), 'Rice')
    await user.click(form.getByRole('button', { name: 'Add item' }))
    expect(await screen.findByRole('searchbox', { name: 'Search items' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your pantry is empty' })).not.toBeInTheDocument()
  })

  it('opens the scanner and the receipt scan', async () => {
    const { pantry, user } = await open()
    await user.click(pantry.getByRole('button', { name: 'Scan barcode' }))
    const scanner = screen.getByRole('dialog')
    await user.click(within(scanner).getByRole('button', { name: 'Cancel' }))
    await user.click(await screen.findByRole('button', { name: 'Scan receipt' }))
    expect(screen.getByRole('heading', { name: 'Scan receipt' })).toBeInTheDocument()
  })
})
