// The browser keeps a copy of the planner so it opens at once. When a newer version has arrived,
// a page that nobody has touched yet reloads by itself. Otherwise `tell` offers it, so nothing typed is lost.
export function watchVersion(tell) {
  const sw = navigator.serviceWorker
  if (!sw || !import.meta.env.PROD) return () => {}
  let touched = false
  let first = !sw.controller // the very first visit installs a copy, that is no update
  let reg
  const touch = () => void (touched = true)
  const changed = () => {
    if (first) return void (first = false)
    if (touched) tell()
    else location.reload()
  }
  const look = () => document.visibilityState === 'visible' && reg?.update().catch(() => {})
  sw.addEventListener('controllerchange', changed)
  addEventListener('pointerdown', touch, true)
  addEventListener('keydown', touch, true)
  addEventListener('input', touch, true) // voice typing and autofill press no keys
  document.addEventListener('visibilitychange', look)
  const timer = setInterval(look, 30 * 60e3)
  sw.register('/sw.js').then((r) => (reg = r), () => {})
  return () => {
    sw.removeEventListener('controllerchange', changed)
    removeEventListener('pointerdown', touch, true)
    removeEventListener('keydown', touch, true)
    removeEventListener('input', touch, true)
    document.removeEventListener('visibilitychange', look)
    clearInterval(timer)
  }
}
