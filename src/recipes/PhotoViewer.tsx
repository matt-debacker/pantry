import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/Sheet'

const MAX_ZOOM = 5
const DOUBLE_TAP_ZOOM = 2.5
const DOUBLE_TAP_MS = 300

const middle = ([a, b]: TouchList) => ({
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
})
const spread = ([a, b]: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/** A recipe's photo, full screen. Pinch or double-tap to zoom, then drag to look around. */
export function PhotoViewer({
  title,
  src,
  onClose,
  children,
}: {
  title: string
  /** Null while there is no photo to show; `children` then says why. */
  src: string | null
  onClose: () => void
  children?: ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)

  // Zooming changes the picture's width inside a scrolling frame, so dragging is plain scrolling.
  // The iPhone app has the page's own zoom turned off.
  useEffect(() => {
    const box = frame.current
    const image = box?.querySelector('img')
    if (!box || !image) return
    let zoom = 1

    /** Zooms, keeping the spot at `x`, `y` on the screen where it is. */
    function zoomTo(next: number, x: number, y: number) {
      if (!box || !image) return
      const before = image.getBoundingClientRect()
      const fitted = before.width / zoom
      zoom = Math.min(MAX_ZOOM, Math.max(1, next))
      image.classList.toggle('zoomed', zoom > 1)
      image.style.width = zoom > 1 ? `${fitted * zoom}px` : ''
      const after = image.getBoundingClientRect()
      box.scrollLeft += after.left + ((x - before.left) / before.width) * after.width - x
      box.scrollTop += after.top + ((y - before.top) / before.height) * after.height - y
    }

    let pinch: { spread: number; zoom: number } | null = null
    let lastTap = 0
    const onTouchStart = (event: TouchEvent) => {
      pinch = event.touches.length === 2 ? { spread: spread(event.touches), zoom } : null
    }
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return
      event.preventDefault()
      const { x, y } = middle(event.touches)
      zoomTo((pinch.zoom * spread(event.touches)) / pinch.spread, x, y)
    }
    const onClick = (event: MouseEvent) => {
      const double = event.timeStamp - lastTap < DOUBLE_TAP_MS
      lastTap = double ? 0 : event.timeStamp
      if (double) zoomTo(zoom > 1 ? 1 : DOUBLE_TAP_ZOOM, event.clientX, event.clientY)
    }
    box.addEventListener('touchstart', onTouchStart, { passive: true })
    // Not passive, so the frame doesn't scroll as well while pinching.
    box.addEventListener('touchmove', onTouchMove, { passive: false })
    box.addEventListener('click', onClick)
    return () => {
      box.removeEventListener('touchstart', onTouchStart)
      box.removeEventListener('touchmove', onTouchMove)
      box.removeEventListener('click', onClick)
    }
  }, [src])

  return (
    <Sheet
      label={`Photo of ${title}`}
      onClose={onClose}
      closeOn="escape"
      className="photo-sheet"
      handle={false}
    >
      <div className="photo-bar">
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close photo" onClick={onClose}>
          <Icon name="cross" size={20} />
        </button>
      </div>
      <div className="photo-frame" ref={frame}>
        {src ? <img src={src} alt={`The recipe’s page: ${title}`} /> : children}
      </div>
      {src && <p className="photo-tip">Pinch to zoom</p>}
    </Sheet>
  )
}
