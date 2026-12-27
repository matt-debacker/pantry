export interface Deps {
  /** Paths of stored photos that no recipe uses. */
  unusedPhotos: () => Promise<string[]>
  deletePhotos: (paths: string[]) => Promise<void>
}

/**
 * One hourly run: deletes the photos no recipe uses. It takes nothing from the request, so it is
 * safe whoever calls it and however often.
 */
export async function handleClean(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return Response.json({ error: 'use POST' }, { status: 405 })
  try {
    const paths = await deps.unusedPhotos()
    if (paths.length) await deps.deletePhotos(paths)
    return Response.json({ deleted: paths.length })
  } catch (error) {
    console.error('clean-photos failed', error)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
}
