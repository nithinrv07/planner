// Writes the planner's dates as an iCalendar feed. Only titles, dates and times go in.
import { events, lastDay } from '../src/lib/calc.js'
import { addDays } from '../src/lib/dates.js'

const clean = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\s+/g, ' ')
const compact = (day) => day.replace(/-/g, '')
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '')

// Lines may hold 75 bytes at most.
function fold(line) {
  const out = []
  let part = ''
  for (const ch of line) {
    if (Buffer.byteLength(part + ch) > 73) {
      out.push(part)
      part = ''
    }
    part += ch
  }
  return [...out, part].join('\r\n ')
}

export function calendarFeed(data, today) {
  const stamp = utc(Date.parse(`${today}T00:00:00Z`))
  const seen = {}
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planner//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Planner', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H']
  for (const e of events(data, today)) {
    if (lastDay(e) < addDays(today, -30)) continue
    const base = `${e.kind}-${e.id}`
    seen[base] = (seen[base] || 0) + 1
    lines.push('BEGIN:VEVENT', `UID:${clean(base)}-${seen[base]}@planner`, `DTSTAMP:${stamp}`, `SUMMARY:${clean(e.title)}`)
    if (/^\d\d:\d\d$/.test(e.time || '') && !e.end) {
      const start = Date.parse(`${e.date}T${e.time}:00+05:30`)
      lines.push(`DTSTART:${utc(start)}`, `DTEND:${utc(start + 30 * 60e3)}`)
    } else lines.push(`DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(addDays(lastDay(e), 1))}`, 'TRANSP:TRANSPARENT')
    lines.push('END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
