import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  const viewport = window.visualViewport
  viewport?.addEventListener('resize', onChange)
  viewport?.addEventListener('scroll', onChange)
  return () => {
    viewport?.removeEventListener('resize', onChange)
    viewport?.removeEventListener('scroll', onChange)
  }
}

function coveredHeight() {
  const viewport = window.visualViewport
  if (!viewport) return 0
  const visibleBottom = viewport.offsetTop + viewport.height
  return Math.max(0, Math.round(document.documentElement.clientHeight - visibleBottom))
}

/**
 * How many pixels at the bottom of the page the on-screen keyboard covers. An iPhone keeps the
 * page's height when the keyboard opens, so anything fixed to the bottom ends up behind it.
 */
export function useCoveredHeight(): number {
  return useSyncExternalStore(subscribe, coveredHeight)
}

/** Less than this is a browser's toolbar coming and going, not a keyboard. */
const SMALLEST_KEYBOARD = 100

function visibleHeightAboveKeyboard() {
  const viewport = window.visualViewport
  // A pinch zoom also shrinks the visual viewport, and must not move anything.
  if (!viewport || viewport.scale > 1.01) return 0
  const hidden = document.documentElement.clientHeight - viewport.height
  return hidden > SMALLEST_KEYBOARD ? Math.round(viewport.height) : 0
}

function visibleTop() {
  return Math.round(window.visualViewport?.offsetTop ?? 0)
}

/**
 * How far down the page's fixed layer the visible part starts. An iPhone moves it when the page is
 * scrolled with the keyboard open, so anything fixed to the top can end up out of sight.
 */
export function useVisibleTop(): number {
  return useSyncExternalStore(subscribe, visibleTop)
}

/** The height left to see while the on-screen keyboard is open, or 0 while it is closed. */
export function useHeightAboveKeyboard(): number {
  return useSyncExternalStore(subscribe, visibleHeightAboveKeyboard)
}
