// The choice is kept on this device. index.html applies it before the first paint.
const KEY = 'planner:theme'
export const THEMES = { system: 'Auto', light: 'Light', dark: 'Dark' }

export function savedTheme() {
  const t = localStorage.getItem(KEY)
  return THEMES[t] ? t : 'system'
}
export function setTheme(t) {
  localStorage.setItem(KEY, t)
  window.applyTheme()
}
