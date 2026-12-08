import { createDetector, GROCERY_FORMATS, zxingDetector } from '../../src/barcode/detector'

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

describe('zxingDetector', () => {
  const video = {} as HTMLVideoElement
  const frame = {} as ImageData

  it('reports grocery codes in the scanner’s format names', async () => {
    const read = vi.fn().mockResolvedValue([
      { text: '0742676400288', format: 'EAN13' },
      { text: 'https://example.com', format: 'QRCode' },
    ])
    const detector = zxingDetector(read, () => frame)
    expect(await detector.detect(video)).toEqual([{ rawValue: '0742676400288', format: 'ean_13' }])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('alternates frames between the usual pass and a fixed threshold', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ text: '742676400288', format: 'UPCA' }])
    const detector = zxingDetector(read, () => frame)
    expect(await detector.detect(video)).toEqual([])
    expect(await detector.detect(video)).toEqual([{ rawValue: '742676400288', format: 'upc_a' }])
    expect(read.mock.calls[0][1]).not.toHaveProperty('binarizer')
    expect(read.mock.calls[1][1]).toMatchObject({ binarizer: 'FixedThreshold' })
  })

  it('reads nothing before the video has a frame', async () => {
    const read = vi.fn()
    expect(await zxingDetector(read, () => null).detect(video)).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })
})
