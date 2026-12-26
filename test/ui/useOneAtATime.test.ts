import { act, renderHook } from '@testing-library/react'
import { useOneAtATime } from '../../src/ui/useOneAtATime'

describe('useOneAtATime', () => {
  it('ignores a second run until the first is done', async () => {
    const { result } = renderHook(() => useOneAtATime())
    let finish: (value: string) => void = () => {}
    const slow = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
    let first: Promise<string | undefined> | undefined
    await act(async () => {
      first = result.current.run(slow)
      expect(await result.current.run(slow)).toBeUndefined()
    })
    expect(slow).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBe(true)

    await act(async () => finish('done'))
    expect(await first).toBe('done')
    expect(result.current.busy).toBe(false)
  })

  it('runs again after a failure, which it passes on', async () => {
    const { result } = renderHook(() => useOneAtATime())
    await act(async () => {
      await expect(result.current.run(() => Promise.reject(new Error('Offline')))).rejects.toThrow(
        'Offline',
      )
    })
    expect(result.current.busy).toBe(false)
    await act(async () => expect(await result.current.run(async () => 1)).toBe(1))
  })
})
