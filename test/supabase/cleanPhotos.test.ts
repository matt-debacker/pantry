// @vitest-environment node
import { handleClean, type Deps } from '../../supabase/functions/clean-photos/handler'

const fakeDeps = (unused: string[]) =>
  ({
    unusedPhotos: vi.fn(async () => unused),
    deletePhotos: vi.fn(async (paths: string[]) => paths.length),
  }) satisfies Deps

const call = (deps: Deps, method = 'POST') =>
  handleClean(new Request('https://fn.example/clean-photos', { method }), deps)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('handleClean', () => {
  it('deletes the photos no recipe uses', async () => {
    const deps = fakeDeps(['h1/a.jpg', 'h1/b.jpg'])
    expect(await (await call(deps)).json()).toEqual({ unused: 2, deleted: 2 })
    expect(deps.deletePhotos).toHaveBeenCalledWith(['h1/a.jpg', 'h1/b.jpg'])
  })

  it('does nothing when every photo is in use', async () => {
    const deps = fakeDeps([])
    expect(await (await call(deps)).json()).toEqual({ unused: 0, deleted: 0 })
    expect(deps.deletePhotos).not.toHaveBeenCalled()
  })

  it('says when only some could be deleted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = { ...fakeDeps(['h1/a.jpg', 'h1/b.jpg']), deletePhotos: async () => 1 }
    expect(await (await call(deps)).json()).toEqual({ unused: 2, deleted: 1 })
    expect(console.error).toHaveBeenCalled()
  })

  it('reports a failure, so it shows in the cron answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = {
      ...fakeDeps(['h1/a.jpg']),
      deletePhotos: () => Promise.reject(new Error('down')),
    }
    expect((await call(deps)).status).toBe(500)
  })

  it('only answers POST', async () => {
    const deps = fakeDeps(['h1/a.jpg'])
    expect((await call(deps, 'GET')).status).toBe(405)
    expect(deps.unusedPhotos).not.toHaveBeenCalled()
  })
})
