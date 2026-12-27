// Every date in the planner is a local-time "YYYY-MM-DD" string.
const pad = (n) => String(n).padStart(2, '0')

export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const toDate = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '')

export const addDays = (s, n) => {
  const d = toDate(s)
  d.setDate(d.getDate() + n)
  return iso(d)
}
const utc = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5)

export const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number)
  return iso(new Date(y, m - 1 + n, 1)).slice(0, 7)
}
export const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

export const fmt = (s, o = { day: 'numeric', month: 'short' }) => toDate(s).toLocaleDateString('en-IN', o)
export const fmtFull = (s) => fmt(s, { weekday: 'short', day: 'numeric', month: 'short' })
export const fmtLong = (s) => fmt(s, { weekday: 'long', day: 'numeric', month: 'long' })
export const fmtMonth = (month) => fmt(`${month}-01`, { month: 'long', year: 'numeric' })

export const relative = (n) =>
  n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
