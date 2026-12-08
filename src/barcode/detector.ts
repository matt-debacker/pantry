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
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  })
  return new BarcodeDetector({ formats: GROCERY_FORMATS })
}
