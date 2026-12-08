import type { GroceryFormat } from './barcode'

export const GROCERY_FORMATS: GroceryFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** The part of the Barcode Detection API the scanner uses. */
export interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string; format: string }[]>
}

interface NativeDetectorClass {
  new (options: { formats: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

/** ZXing's names for the grocery formats. */
const ZXING_FORMATS = { EAN13: 'ean_13', EAN8: 'ean_8', UPCA: 'upc_a', UPCE: 'upc_e' } as const

type ZxingFormat = keyof typeof ZXING_FORMATS
type ReadFn = (
  image: ImageData,
  options: { formats: ZxingFormat[]; tryHarder: boolean; binarizer?: 'FixedThreshold' },
) => Promise<{ text: string; format: string }[]>

/**
 * Wraps ZXing as a Detector. Each frame is read twice when needed: first with
 * ZXing's usual binarizer, then with a fixed threshold. The second pass reads
 * codes the first misses on busy or speckled labels, such as the printed
 * texture at the bottom of some tea tins.
 */
export function zxingDetector(
  read: ReadFn,
  grabFrame: (video: HTMLVideoElement) => ImageData | null,
): Detector {
  const formats = Object.keys(ZXING_FORMATS) as ZxingFormat[]
  return {
    async detect(video) {
      const frame = grabFrame(video)
      if (!frame) return []
      let results = await read(frame, { formats, tryHarder: true })
      if (results.length === 0) {
        results = await read(frame, { formats, tryHarder: true, binarizer: 'FixedThreshold' })
      }
      return results.flatMap(({ text, format }) => {
        const ours = ZXING_FORMATS[format as ZxingFormat]
        return ours ? [{ rawValue: text, format: ours }] : []
      })
    },
  }
}

/** Copies the video's current frame into pixels ZXing can read. */
function grabFrame(video: HTMLVideoElement): ImageData | null {
  const { videoWidth: width, videoHeight: height } = video
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(video, 0, 0)
  return context.getImageData(0, 0, width, height)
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
  return zxingDetector(readBarcodes, grabFrame)
}
