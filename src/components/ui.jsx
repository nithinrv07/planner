import { calendarLink } from '../lib/calc.js'
import { daysBetween, fmtFull } from '../lib/dates.js'

const LOOKS = {
  soft: 'bg-soft text-ink',
  dark: 'bg-ink text-bg',
  card: 'bg-bg text-ink',
  // For the bright panels, whose text is always dark
  glass: 'bg-white/55 text-on',
  onDark: 'bg-on text-white',
}
const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-1.5 font-semibold transition-transform active:scale-[.97] disabled:opacity-45'

export const Button = ({ look = 'soft', className = '', type = 'button', ...p }) => (
  <button type={type} className={`${button} ${LOOKS[look]} ${className}`} {...p} />
)

export const Tag = ({ tone, children }) => (
  <span className={`tone-${tone} inline-block rounded-lg bg-(--c) px-2 text-sm font-semibold whitespace-nowrap text-(--t)`}>{children}</span>
)

// One row of filters. On a phone it slides sideways to the screen edge, on a laptop it wraps.
export const Chips = ({ of, value, onPick, label }) => (
  <div role="group" aria-label={label} className="chips -mx-4 mb-3.5 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:px-0">
    {Object.entries(of).map(([k, text]) => (
      <button
        key={k}
        aria-pressed={value === k}
        onClick={(e) => {
          e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
          onPick(k)
        }}
        className="min-h-11 shrink-0 rounded-full bg-soft px-3.5 font-semibold whitespace-nowrap aria-pressed:bg-ink aria-pressed:text-bg"
      >
        {text}
      </button>
    ))}
  </div>
)

export const List = ({ className = '', children }) => (
  <ul className={`divide-y-[1.5px] divide-line border-y-[1.5px] border-line ${className}`}>{children}</ul>
)
export const Item = ({ className = '', children }) => <li className={`flex items-center gap-3 py-2.5 ${className}`}>{children}</li>

export const Heading = ({ title, children }) => (
  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
    {typeof title === 'string' ? <h2>{title}</h2> : title}
    {children}
  </div>
)

export const Empty = ({ ready, children }) => <p className="text-mute">{ready ? children : 'Loading'}</p>

export const Options = ({ of }) =>
  Object.entries(of).map(([k, t]) => (
    <option key={k} value={k}>
      {t}
    </option>
  ))

export const CalendarLink = ({ event }) => (
  <a
    className={`${button} ${LOOKS.soft} mt-1 text-sm`}
    href={calendarLink(event)}
    target="_blank"
    rel="noopener"
    aria-label={`Add ${event.title} to Google Calendar`}
  >
    Add to Google Calendar
  </a>
)

export function DaysLeft({ now, date, tone }) {
  const n = Math.max(0, daysBetween(now, date))
  return (
    <span className={`tone-${tone} min-w-16 shrink-0 rounded-2xl bg-(--c) px-1.5 pt-2.5 pb-1.5 text-center text-(--t)`}>
      <span className="block font-head text-[26px] leading-none font-bold">{n}</span>
      <span className="block text-sm leading-tight">{n === 1 ? 'day' : 'days'}</span>
    </span>
  )
}

export const When = ({ event: e }) => (
  <p className="text-sm text-mute">
    {fmtFull(e.date)}
    {e.end && ` to ${fmtFull(e.end)}`}
    {e.time && `, ${e.time}`}
  </p>
)

export const Bar = ({ percent, hot }) => (
  <div className="h-4 overflow-hidden rounded-lg bg-line">
    <div className={`h-full transition-[width] duration-700 ease-out ${hot ? 'bg-trip' : 'bg-money'}`} style={{ width: `${Math.min(100, percent)}%` }} />
  </div>
)
