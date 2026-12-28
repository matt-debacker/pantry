import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { normalizeBarcode, type GroceryFormat } from '@shelftotable/core/barcode/barcode'
import { createDetector, type Detector } from './detector'
import { ErrorMessage } from '../ui/ErrorMessage'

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
  return navigator.mediaDevices.getUserMedia({
    // Without a size, laptop webcams default to 640×480, too blurry for most barcodes.
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
  })
}

/** Time between reads, so the phone isn't decoding every frame. */
const SCAN_INTERVAL_MS = 250
/** After this many failed reads in a row (about 5 seconds), the reader is broken, not warming up. */
const MAX_FAILED_READS = 20

function cameraProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access is off. Turn it on in Settings > Privacy & Security > Camera, or type the barcode below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found. Type the barcode below instead.'
  }
  if (name === 'NotSupportedError') {
    return 'The camera isn’t available. Type the barcode below instead.'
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
  const section = useRef<HTMLElement>(null)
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

  // The sheet would otherwise focus the barcode box, and the iPhone keyboard would open over the
  // buttons. A layout effect, so this runs before the sheet looks for something to focus.
  useLayoutEffect(() => section.current?.focus(), [])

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

      let failedReads = 0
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
          failedReads = 0
        } catch (err) {
          // Closed or a code was typed while this read was running.
          if (stopped) return
          // A frame can fail while the video starts; only a long run of failures is a problem.
          if (++failedReads === 1) console.warn('Barcode reader failed on a frame', err)
          if (failedReads >= MAX_FAILED_READS) {
            stop()
            setProblem('The barcode reader isn’t working. Type the barcode below.')
            return
          }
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
    <section ref={section} className="scanner" aria-label="Scan a barcode" tabIndex={-1}>
      <div className="scanner-view">
        <video ref={videoRef} muted playsInline aria-label="Camera" />
        {!problem && <p className="hint">Point the camera at the barcode.</p>}
      </div>
      <ErrorMessage>{problem}</ErrorMessage>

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
        <ErrorMessage>{typedError}</ErrorMessage>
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
