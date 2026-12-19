// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { normalizeBarcode, type GroceryFormat } from '@shelftotable/core/barcode/barcode'
import { zxingDetector } from '../../src/barcode/detector'
import photoDataUrl from './fixtures/tea-tin.jpg?inline'

/** The bytes of a base64 data: URL, as Vite's ?inline imports give them. */
const bytes = (dataUrl: string) =>
  Uint8Array.from(atob(dataUrl.split(',')[1]), (char) => char.charCodeAt(0))

// Runs the real ZXing reader, so a change in zxing-wasm's format names or
// options can't silently stop the scanner from reading anything.
const wasmPath = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm')
prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(readFileSync(wasmPath)).buffer } })

describe('zxingDetector with the real reader', () => {
  it('reads the tea tin from a phone photo', async () => {
    // Cropped from a photo of a Republic of Tea tin, UPC-A 742676400288.
    const photo = bytes(photoDataUrl)
    const detector = zxingDetector(readBarcodes, () => photo)
    const video = {} as HTMLVideoElement

    // Both passes must read it, so the fixed-threshold options are valid too.
    for (let pass = 0; pass < 2; pass++) {
      const [result] = await detector.detect(video)
      expect(result).toBeDefined()
      expect(normalizeBarcode(result.rawValue, result.format as GroceryFormat)).toBe(
        '0742676400288',
      )
    }
  })
})
