/**
 * Calls back when the app comes back into view (tab or home-screen app reopened).
 * Membership isn't sent live, so this is when we notice someone left or joined
 * from another device. Returns a function that stops listening.
 */
export function onAppFocus(callback: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') callback()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', callback)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', callback)
  }
}
