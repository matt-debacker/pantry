import { createDetector, GROCERY_FORMATS } from './detector'

describe('createDetector', () => {
  afterEach(() => {
    delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector
  })

  it('uses the browser’s own reader when it supports grocery barcodes', async () => {
    const created: unknown[] = []
    class NativeDetector {
      static getSupportedFormats = async () => ['qr_code', ...GROCERY_FORMATS]
      constructor(options: unknown) {
        created.push(options)
      }
      detect = async () => []
    }
    ;(globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = NativeDetector
    expect(await createDetector()).toBeInstanceOf(NativeDetector)
    expect(created).toEqual([{ formats: GROCERY_FORMATS }])
  })

  it('falls back to the bundled reader otherwise', async () => {
    class QrOnly {
      static getSupportedFormats = async () => ['qr_code']
    }
    ;(globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = QrOnly
    const detector = await createDetector()
    expect(detector).not.toBeInstanceOf(QrOnly)
    expect(typeof detector.detect).toBe('function')
  })
})
