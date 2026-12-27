import { act, renderHook } from '@testing-library/react'
import { useAttempt } from '../../src/ui/useAttempt'

describe('useAttempt', () => {
  it('says whether the action worked, and clears the last error when trying again', async () => {
    const { result } = renderHook(() => useAttempt())
    await act(async () => {
      const failing = () => Promise.reject(new Error('Offline'))
      expect(await result.current.attempt(failing, 'Could not save')).toBe(false)
    })
    expect(result.current.error).toBe('Offline')
    expect(result.current.busy).toBe(false)

    await act(async () => {
      expect(await result.current.attempt(async () => {}, 'Could not save')).toBe(true)
    })
    expect(result.current.error).toBeNull()
  })

  it('shows the fallback for an error without a message', async () => {
    const { result } = renderHook(() => useAttempt())
    await act(async () => {
      await result.current.attempt(() => Promise.reject(new Error()), 'Could not save')
    })
    expect(result.current.error).toBe('Could not save')
  })

  it('ignores a second tap while the first is running', async () => {
    const { result } = renderHook(() => useAttempt())
    let finish: () => void = () => {}
    const slow = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    await act(async () => {
      void result.current.attempt(slow, 'Could not save')
      expect(await result.current.attempt(slow, 'Could not save')).toBe(false)
    })
    expect(slow).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBe(true)
    await act(async () => finish())
    expect(result.current.busy).toBe(false)
  })
})
