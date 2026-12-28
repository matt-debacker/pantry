import { registerPlugin } from '@capacitor/core'

/** The iOS app's own plugin, in `ios/App/App/PageHoldPlugin.swift`. */
const PageHold = registerPlugin<{
  set(options: { held: boolean }): Promise<void>
  addListener(event: 'keyboard', handler: (keyboard: { covered: number }) => void): Promise<unknown>
}>('PageHold')

/** More than this is the on-screen keyboard, which the page measures for itself. */
const TALLEST_TOOLBAR = 100

/**
 * Keeps `--keyboard-toolbar` at the height of the toolbar iOS shows for a hardware keyboard, so
 * that sheets can keep their buttons above it.
 */
export function watchKeyboardToolbar() {
  void PageHold.addListener('keyboard', ({ covered }) => {
    const toolbar = covered <= TALLEST_TOOLBAR ? Math.round(covered) : 0
    document.documentElement.style.setProperty('--keyboard-toolbar', `${toolbar}px`)
  }).catch(() => {})
}

/** How many holds are open, as one sheet can sit on top of another. */
let holds = 0

function tell() {
  void PageHold.set({ held: holds > 0 }).catch(() => {})
}

/** Lets go of a hold left over from before the web app was reloaded. */
export function resetPageHold() {
  holds = 0
  tell()
}

/** Stops iOS from scrolling the page. Returns a function that lets it scroll again. */
export function holdPage(): () => void {
  holds += 1
  if (holds === 1) tell()
  let released = false
  return () => {
    if (released) return
    released = true
    holds -= 1
    if (holds === 0) tell()
  }
}
