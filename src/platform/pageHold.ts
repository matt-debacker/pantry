import { registerPlugin } from '@capacitor/core'

/** The iOS app's own plugin, in `ios/App/App/PageHoldPlugin.swift`. */
const PageHold = registerPlugin<{ set(options: { held: boolean }): Promise<void> }>('PageHold')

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
