/**
 * Makes the next call to a store method wait, like a slow connection. `release` lets it through;
 * `fail` makes it fail instead, without changing anything.
 */
export function holdNextCall<K extends string>(
  store: Record<K, (...args: never[]) => Promise<unknown>>,
  method: K,
) {
  const original = store[method].bind(store)
  let release: () => void = () => {}
  let fail: (error: Error) => void = () => {}
  const held = new Promise<void>((resolve, reject) => {
    release = resolve
    fail = reject
  })
  const calls = vi.spyOn(store, method as never) as unknown as ReturnType<typeof vi.fn>
  calls.mockImplementationOnce(async (...args: never[]) => {
    await held
    return original(...args)
  })
  return { calls, release, fail }
}
