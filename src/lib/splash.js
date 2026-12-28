// The opening animation lives in index.html, so it shows before this code has loaded.
const SHORTEST = 900 // long enough for the tick to finish drawing
const LONGEST = 8000 // then show the planner anyway, with its own loading text

export function hideSplash() {
  const el = document.getElementById('splash')
  if (!el || el.dataset.leaving) return
  el.dataset.leaving = 'yes'
  setTimeout(() => {
    el.classList.add('leave')
    setTimeout(() => el.remove(), 300)
  }, Math.max(0, SHORTEST - performance.now()))
}
setTimeout(hideSplash, LONGEST)
