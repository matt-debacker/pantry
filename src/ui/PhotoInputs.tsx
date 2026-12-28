import type { Ref } from 'react'

/**
 * The hidden file inputs behind "Take photo" and "Choose from library". A button opens one with
 * `click()` on its ref. `several` lets more than one be picked from the library at a time.
 */
export function PhotoInputs({
  camera,
  library,
  several = false,
  onPick,
}: {
  camera: Ref<HTMLInputElement>
  library: Ref<HTMLInputElement>
  several?: boolean
  onPick: (files: File[]) => void
}) {
  const pick = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])]
    // So that picking the same photo again counts as a change.
    input.value = ''
    if (files.length > 0) onPick(files)
  }
  return (
    <>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Photo from the camera"
        hidden
        onChange={(event) => pick(event.target)}
      />
      <input
        ref={library}
        type="file"
        accept="image/*"
        multiple={several}
        aria-label="Photo from the library"
        hidden
        onChange={(event) => pick(event.target)}
      />
    </>
  )
}
