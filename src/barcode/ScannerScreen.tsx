import { useEffect, useRef, useState, type FormEvent } from 'react'
import { normalizeBarcode, type GroceryFormat } from './barcode'
import { createDetector, type Detector } from './detector'

interface Props {
  /** Called once with a valid, normalized barcode. */
  onDetected: (barcode: string) => void
  onCancel: () => void
  /** For tests: stand-ins for the camera and the reader. */
  openCamera?: () => Promise<MediaStream>
  loadDetector?: () => Promise<Detector>
}

async function openRearCamera() {
  // Missing over plain http and in some in-app browsers.
  if (!navigator.mediaDevices?.getUserMedia)
    throw new DOMException('No camera API', 'NotSupportedError')
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
}

/** Time between reads, so the phone isn't decoding every frame. */
const SCAN_INTERVAL_MS = 250

function cameraProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access is blocked. Allow it in your browser settings, or type the barcode below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found. Type the barcode below instead.'
  }
  if (name === 'NotSupportedError') {
    return 'This browser can’t use the camera. Type the barcode below instead.'
  }
  return 'The camera could not start. Type the barcode below instead.'
}

/**
 * Full-screen barcode scanner using the rear camera. Stops the camera as soon
 * as it reads a valid grocery barcode. When there's no camera or access is
 * blocked, the barcode can be typed instead.
 */
export function ScannerScreen({
  onDetected,
  onCancel,
  openCamera = openRearCamera,
  loadDetector = createDetector,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [typedError, setTypedError] = useState<string | null>(null)
  // Set once a code is reported; the parent is expected to close the screen then.
  const done = useRef(false)
  // Turns the camera off; set by the effect that opens it.
  const stopCamera = useRef<() => void>(() => {})
  // Kept in refs so new functions from the parent don't restart the camera.
  const detected = useRef(onDetected)
  const deps = useRef({ openCamera, loadDetector })
  useEffect(() => {
    detected.current = onDetected
    deps.current = { openCamera, loadDetector }
  })

  /** Reports a code once, whether scanned or typed, and turns the camera off. */
  function finish(code: string) {
    if (done.current) return
    done.current = true
    stopCamera.current()
    detected.current(code)
  }

  useEffect(() => {
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const stop = () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
    stopCamera.current = stop

    async function start() {
      // Start both at once, but keep the stream as soon as it opens so stop()
      // can always turn the camera off, even if the reader fails to load.
      const detectorLoad = deps.current.loadDetector()
      detectorLoad.catch(() => undefined)
      try {
        stream = await deps.current.openCamera()
      } catch (err) {
        if (!stopped) setProblem(cameraProblem(err))
        return
      }
      if (stopped) return stop()
      let detector: Detector
      try {
        detector = await detectorLoad
      } catch {
        stop()
        setProblem(
          'The barcode reader couldn’t load. Check your connection, or type the barcode below.',
        )
        return
      }
      if (stopped) return stop()
      const video = videoRef.current
      if (!video) return stop()
      video.srcObject = stream
      await video.play().catch(() => undefined)

      const scan = async () => {
        if (stopped) return
        try {
          for (const { rawValue, format } of await detector.detect(video)) {
            const code = normalizeBarcode(rawValue, format as GroceryFormat)
            if (code) {
              finish(code)
              return
            }
          }
        } catch {
          // A frame that can't be read yet (video still starting); try the next one.
        }
        if (!stopped) timer = setTimeout(() => void scan(), SCAN_INTERVAL_MS)
      }
      void scan()
    }

    void start()
    return stop
  }, [])

  function submitTyped(event: FormEvent) {
    event.preventDefault()
    const code = normalizeBarcode(typed)
    if (!code) return setTypedError('That doesn’t look like a grocery barcode. Check the digits.')
    setTypedError(null)
    finish(code)
  }

  return (
    <section className="scanner" aria-label="Scan a barcode">
      <div className="scanner-view">
        <video ref={videoRef} muted playsInline aria-label="Camera" />
        {!problem && <p className="hint">Point the camera at the barcode.</p>}
      </div>
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}

      <form className="inline-form" onSubmit={submitTyped} noValidate>
        <label>
          Type the barcode
          <input
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setTypedError(null)
            }}
          />
        </label>
        <button type="submit" className="primary">
          Look up
        </button>
        {typedError && (
          <p role="alert" className="error">
            {typedError}
          </p>
        )}
      </form>

      <button
        type="button"
        onClick={() => {
          stopCamera.current()
          onCancel()
        }}
      >
        Cancel
      </button>
    </section>
  )
}
