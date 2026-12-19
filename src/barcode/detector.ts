import type { ReaderOptions, ReadResult } from 'zxing-wasm/reader'
import type { GroceryFormat } from '@shelftotable/core/barcode/barcode'

export const GROCERY_FORMATS: GroceryFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** The part of the Barcode Detection API the scanner uses. */
export interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string; format: string }[]>
}

interface NativeDetectorClass {
  new (options: { formats: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

/** ZXing's names for the grocery formats; the type checks them against zxing-wasm's. */
const ZXING_FORMATS = {
  EAN13: 'ean_13',
  EAN8: 'ean_8',
  UPCA: 'upc_a',
  UPCE: 'upc_e',
} as const satisfies Partial<Record<ReadResult['format'], GroceryFormat>>

type ZxingFormat = keyof typeof ZXING_FORMATS
/** What ZXing reads: pixels from the camera, or image file bytes in tests. */
export type Frame = ImageData | Uint8Array
type ReadFn = (
  image: Frame,
  options: ReaderOptions,
) => Promise<Pick<ReadResult, 'text' | 'format'>[]>

/**
 * Wraps ZXing as a Detector. Frames alternate between ZXing's usual binarizer
 * and a fixed threshold, which reads codes the usual one misses on busy or
 * speckled labels, such as the printed texture at the bottom of some tea
 * tins. One decode per frame keeps the scanner as light as a single pass.
 */
export function zxingDetector(
  read: ReadFn,
  grabFrame: (video: HTMLVideoElement) => Frame | null,
): Detector {
  const formats = Object.keys(ZXING_FORMATS) as ZxingFormat[]
  let fixedThreshold = false
  return {
    async detect(video) {
      const frame = grabFrame(video)
      if (!frame) return []
      const results = await read(frame, {
        formats,
        tryHarder: true,
        ...(fixedThreshold && { binarizer: 'FixedThreshold' }),
      })
      fixedThreshold = !fixedThreshold
      return results.flatMap(({ text, format }) => {
        const ours = ZXING_FORMATS[format as ZxingFormat]
        return ours ? [{ rawValue: text, format: ours }] : []
      })
    },
  }
}

/** Copies the video's current frame into pixels ZXing can read, reusing one canvas. */
function frameGrabber(): (video: HTMLVideoElement) => ImageData | null {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  return (video) => {
    const { videoWidth: width, videoHeight: height } = video
    if (!context || !width || !height) return null
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    context.drawImage(video, 0, 0)
    return context.getImageData(0, 0, width, height)
  }
}

/**
 * A barcode reader for grocery codes. Uses the browser's own reader where it
 * supports them (Chrome on Android), otherwise the open-source ZXing reader,
 * which runs on the phone (iPhone Safari has no built-in reader). The reader's
 * .wasm file is bundled with the app and loaded only when scanning starts, so
 * nothing is fetched from a third-party CDN.
 */
export async function createDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector
  if (native) {
    const supported: string[] = await native.getSupportedFormats().catch(() => [])
    if (GROCERY_FORMATS.every((f) => supported.includes(f))) {
      return new native({ formats: GROCERY_FORMATS })
    }
  }
  const [{ readBarcodes, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  })
  return zxingDetector(readBarcodes, frameGrabber())
}
