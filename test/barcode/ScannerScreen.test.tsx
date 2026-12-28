import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ScannerScreen } from '../../src/barcode/ScannerScreen'
import type { Detector } from '../../src/barcode/detector'
import { Sheet } from '../../src/ui/Sheet'

function fakeStream() {
  const track = { stop: vi.fn() }
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track }
}

beforeAll(() => {
  // jsdom has no media playback.
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: () => Promise.resolve(),
  })
})

describe('ScannerScreen', () => {
  it('reports the first valid barcode the camera reads, then stops the camera', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { stream, track } = fakeStream()
      const detect = vi
        .fn<Detector['detect']>()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ rawValue: '12345', format: 'ean_13' }])
        .mockResolvedValue([{ rawValue: '049000028911', format: 'upc_a' }])
      const onDetected = vi.fn()
      render(
        <ScannerScreen
          onDetected={onDetected}
          onCancel={() => {}}
          openCamera={async () => stream}
          loadDetector={async () => ({ detect })}
        />,
      )
      await act(() => vi.advanceTimersByTimeAsync(1000))

      expect(onDetected).toHaveBeenCalledTimes(1)
      expect(onDetected).toHaveBeenCalledWith('0049000028911')
      expect(track.stop).toHaveBeenCalled()
      const calls = detect.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(detect).toHaveBeenCalledTimes(calls)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads 8 digits by the format the camera reports', async () => {
    const { stream } = fakeStream()
    const onDetected = vi.fn()
    render(
      <ScannerScreen
        onDetected={onDetected}
        onCancel={() => {}}
        openCamera={async () => stream}
        loadDetector={async () => ({
          detect: async () => [{ rawValue: '04252614', format: 'upc_e' }],
        })}
      />,
    )
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('0042100005264'))
  })

  it('explains a blocked camera and lets the barcode be typed', async () => {
    const onDetected = vi.fn()
    render(
      <ScannerScreen
        onDetected={onDetected}
        onCancel={() => {}}
        openCamera={() => Promise.reject(new DOMException('denied', 'NotAllowedError'))}
        loadDetector={async () => ({ detect: async () => [] })}
      />,
    )
    expect(
      await screen.findByText(/Turn it on in Settings > Privacy & Security > Camera/),
    ).toHaveAttribute('role', 'alert')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Type the barcode'), '3017624010702')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(screen.getByText(/doesn’t look like a grocery barcode/)).toBeInTheDocument()
    expect(onDetected).not.toHaveBeenCalled()
    // Editing clears the message.
    await user.type(screen.getByLabelText('Type the barcode'), '1')
    expect(screen.queryByText(/doesn’t look like a grocery barcode/)).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Type the barcode'))
    await user.type(screen.getByLabelText('Type the barcode'), '3017 6240 10701')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(onDetected).toHaveBeenCalledWith('3017624010701')
  })

  it('says when there is no camera', async () => {
    render(
      <ScannerScreen
        onDetected={() => {}}
        onCancel={() => {}}
        openCamera={() => Promise.reject(new DOMException('none', 'NotFoundError'))}
        loadDetector={async () => ({ detect: async () => [] })}
      />,
    )
    expect(await screen.findByText(/No camera was found/)).toHaveAttribute('role', 'alert')
  })

  it('turns the camera off and explains when the reader fails to load', async () => {
    const { stream, track } = fakeStream()
    render(
      <ScannerScreen
        onDetected={() => {}}
        onCancel={() => {}}
        openCamera={async () => stream}
        loadDetector={() =>
          Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
        }
      />,
    )
    expect(await screen.findByText(/barcode reader couldn’t load/)).toHaveAttribute('role', 'alert')
    expect(track.stop).toHaveBeenCalled()
  })

  it('stops and explains when the reader keeps failing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { stream, track } = fakeStream()
      const detect = vi.fn<Detector['detect']>().mockRejectedValue(new Error('wasm failed'))
      render(
        <ScannerScreen
          onDetected={() => {}}
          onCancel={() => {}}
          openCamera={async () => stream}
          loadDetector={async () => ({ detect })}
        />,
      )
      await act(() => vi.advanceTimersByTimeAsync(2000))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await act(() => vi.advanceTimersByTimeAsync(4000))

      expect(screen.getByRole('alert')).toHaveTextContent(/reader isn’t working/)
      expect(track.stop).toHaveBeenCalled()
      expect(warn).toHaveBeenCalledTimes(1)
      const calls = detect.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(detect).toHaveBeenCalledTimes(calls)
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('turns the camera off when closed before the reader loads', async () => {
    const { stream, track } = fakeStream()
    let failLoad: (err: Error) => void = () => {}
    const { unmount } = render(
      <ScannerScreen
        onDetected={() => {}}
        onCancel={() => {}}
        openCamera={async () => stream}
        loadDetector={() => new Promise((_resolve, reject) => (failLoad = reject))}
      />,
    )
    await act(async () => {})
    unmount()
    await act(async () => failLoad(new Error('offline')))
    expect(track.stop).toHaveBeenCalled()
  })

  it('turns the camera off on Cancel', async () => {
    const { stream, track } = fakeStream()
    const onCancel = vi.fn()
    render(
      <ScannerScreen
        onDetected={() => {}}
        onCancel={onCancel}
        openCamera={async () => stream}
        loadDetector={async () => ({ detect: async () => [] })}
      />,
    )
    await act(async () => {})
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }))
    expect(track.stop).toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalled()
  })

  it('turns the camera off when closed', async () => {
    const { stream, track } = fakeStream()
    const { unmount } = render(
      <ScannerScreen
        onDetected={() => {}}
        onCancel={() => {}}
        openCamera={async () => stream}
        loadDetector={async () => ({ detect: async () => [] })}
      />,
    )
    await act(async () => {})
    unmount()
    expect(track.stop).toHaveBeenCalled()
  })

  it('turns the camera off and reports once when a code is typed', async () => {
    const { stream, track } = fakeStream()
    const onDetected = vi.fn()
    render(
      <ScannerScreen
        onDetected={onDetected}
        onCancel={() => {}}
        openCamera={async () => stream}
        loadDetector={async () => ({ detect: async () => [] })}
      />,
    )
    await act(async () => {})
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Type the barcode'), '96385074')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(track.stop).toHaveBeenCalled()
    expect(onDetected).toHaveBeenCalledTimes(1)
    expect(onDetected).toHaveBeenCalledWith('96385074')
  })

  it('takes focus without focusing the barcode box, which would open the keyboard', async () => {
    const { stream } = fakeStream()
    render(
      <Sheet label="Scan a barcode" onClose={() => {}}>
        <ScannerScreen
          onDetected={() => {}}
          onCancel={() => {}}
          openCamera={async () => stream}
          loadDetector={async () => ({ detect: async () => [] })}
        />
      </Sheet>,
    )
    await act(async () => {})
    expect(screen.getByRole('region', { name: 'Scan a barcode' })).toHaveFocus()
    const user = userEvent.setup()
    await user.tab()
    expect(screen.getByLabelText('Type the barcode')).toHaveFocus()
  })
})
