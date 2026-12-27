import { useEffect, useState } from 'react'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { PhotoViewer } from './PhotoViewer'

/** The photo a saved recipe was imported from: a small thumbnail that opens it full screen. */
export function RecipePhoto({
  title,
  path,
  loadPhoto,
}: {
  title: string
  path: string
  loadPhoto: (path: string) => Promise<Blob>
}) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let left = false
    let url: string | null = null
    loadPhoto(path).then(
      (blob) => {
        if (left) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      },
      () => {
        if (!left) setFailed(true)
      },
    )
    return () => {
      left = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [loadPhoto, path, tries])

  function retry() {
    setFailed(false)
    setTries((n) => n + 1)
  }

  return (
    <>
      <button
        type="button"
        className="recipe-photo"
        onClick={() => {
          if (failed) retry()
          setOpen(true)
        }}
      >
        <span className="photo-thumb" aria-hidden="true">
          {src ? <img src={src} alt="" /> : <Icon name="camera" size={20} />}
        </span>
        View original photo
      </button>
      {open && (
        <PhotoViewer title={title} src={src} onClose={() => setOpen(false)}>
          {failed ? (
            <div className="photo-missing">
              <ErrorMessage>
                Couldn’t load the photo. Check your connection and try again.
              </ErrorMessage>
              <button type="button" onClick={retry}>
                Try again
              </button>
            </div>
          ) : (
            <p role="status" className="photo-missing">
              Loading the photo…
            </p>
          )}
        </PhotoViewer>
      )}
    </>
  )
}
