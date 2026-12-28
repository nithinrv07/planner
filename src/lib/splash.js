// The opening animation lives in index.html, so it shows before this code has loaded.
export const SHORTEST = 900 // long enough for the tick to finish drawing
const LONGEST = 8000 // then show the planner anyway, with its own loading text

export const splashIsUp = () => !!document.getElementById('splash') && performance.now() < LONGEST

// `wait` keeps it a little longer, while the welcome opens over it.
export function hideSplash(wait = 0) {
  const el = document.getElementById('splash')
  if (!el || el.dataset.leaving) return
  el.dataset.leaving = 'yes'
  setTimeout(() => {
    el.classList.add('leave')
    setTimeout(() => el.remove(), 300)
  }, Math.max(0, SHORTEST - performance.now()) + wait)
}
setTimeout(() => hideSplash(), LONGEST)
