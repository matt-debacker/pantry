export interface Deps {
  /** Paths of stored photos that no recipe uses. */
  unusedPhotos: () => Promise<string[]>
  /** Deletes the photos, and returns how many were there to delete. */
  deletePhotos: (paths: string[]) => Promise<number>
}

/**
 * One hourly run: deletes the photos no recipe uses. It takes nothing from the request, so it is
 * safe whoever calls it and however often.
 */
export async function handleClean(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'use POST' }, { status: 405 })
  try {
    const paths = await deps.unusedPhotos()
    const deleted = paths.length ? await deps.deletePhotos(paths) : 0
    // Any left over are still unused, so the next run tries them again.
    if (deleted < paths.length) console.error(`deleted ${deleted} of ${paths.length} photos`)
    return Response.json({ unused: paths.length, deleted })
  } catch (error) {
    console.error('clean-photos failed', error)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
}
