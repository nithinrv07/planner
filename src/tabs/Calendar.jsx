import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { Button, CalendarLink, Empty, Heading, Item, List, Options, Tag } from '../components/ui.jsx'
import { events, eventsOn, list, rupees, tripLegs } from '../lib/calc.js'
import { HOLIDAYS, TICKET, TYPES } from '../lib/constants.js'
import { addMonths, daysBetween, daysInMonth, fmtFull, fmtLong, fmtMonth, isDate, relative, toDate } from '../lib/dates.js'
import { useStore } from '../lib/store.jsx'
import { useSwipe } from '../lib/swipe.js'

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function DayDetail({ day, items, go }) {
  const { data } = useStore()
  const { edit, add } = useDialog()
  const spent = list(data.spends).filter((s) => s.date === day && s.kind === 'out').reduce((a, s) => a + (+s.amount || 0), 0)
  const diary = data.diary[day]?.text
  return (
    <section>
      <h2 className="mb-2.5">{fmtLong(day)}</h2>
      {HOLIDAYS[day] && <p className="mb-2"><Tag tone="trip">Holiday</Tag> {HOLIDAYS[day]}</p>}
      {items.length ? (
        <List>
          {items.map((e, i) => (
            <Item key={i}>
              <div className="min-w-0 flex-1">
                <Tag tone={e.type}>{TYPES[e.type]}</Tag>
                <p className="font-semibold wrap-anywhere">{e.title}</p>
                <CalendarLink event={e} />
              </div>
              {e.page ? <Button onClick={() => go(e.page)} aria-label={`Open ${e.title}`}>Open</Button> : <Button onClick={() => edit(e.kind, e.id)} aria-label={`Edit ${e.title}`}>Edit</Button>}
            </Item>
          ))}
        </List>
      ) : (
        <p className="text-mute">Nothing on this day.</p>
      )}
      {spent > 0 && <p className="mt-3"><strong>Spent</strong> {rupees(spent)}</p>}
      {diary && (
        <div className="mt-3">
          <strong>Diary</strong>
          <p className="wrap-anywhere whitespace-pre-wrap">{diary}</p>
        </div>
      )}
      <Button className="mt-3.5" onClick={() => add('task', { preset: { date: day } })}>Add task on this day</Button>
    </section>
  )
}

function Trips() {
  const { data, now, ready, patch } = useStore()
  const { edit, add } = useDialog()
  const trips = list(data.trips)
    .filter((t) => isDate(t.travel) && (t.back || t.travel) >= now)
    .sort((a, b) => a.travel.localeCompare(b.travel))
  return (
    <section>
      <Heading title="Train tickets"><Button onClick={() => add('trip')}>Add trip</Button></Heading>
      <p className="mb-2.5 text-mute">
        General booking opens 60 days before travel at 8 am. Accounts without Aadhaar verification wait until 4 pm on the first day.
      </p>
      {trips.length ? (
        <List>
          {trips.map((t) => (
            <Item key={t.id} className="flex-wrap">
              <div className="min-w-55 flex-1">
                <strong className="font-semibold wrap-anywhere">{t.name}</strong>
                {tripLegs(t).filter((l) => l.date >= now).map(({ date, word, opens }) => {
                  const wait = daysBetween(now, opens)
                  return (
                    <div key={word}>
                      <p className="text-sm">
                        {word === 'travel' ? 'Travel' : 'Return'} {fmtFull(date)}.{' '}
                        {t.status === 'book' &&
                          (wait > 0 ? `Booking opens ${fmtFull(opens)}, ${relative(wait).toLowerCase()}`
                            : <strong>{wait === 0 ? 'Booking opens today at 8 am' : 'Booking is open now'}</strong>)}
                      </p>
                      {t.status === 'book' && wait > 0 && (
                        <CalendarLink event={{ date: opens, time: '07:45', title: `Book ${t.name} ${word} ticket (opens 8 am)` }} />
                      )}
                    </div>
                  )
                })}
              </div>
              <select className="field w-auto" aria-label={`Ticket status for ${t.name}`} value={t.status} onChange={(e) => patch('trips', t.id, { status: e.target.value })}>
                <Options of={TICKET} />
              </select>
              <Button onClick={() => edit('trip', t.id)} aria-label={`Edit ${t.name}`}>Edit</Button>
            </Item>
          ))}
        </List>
      ) : (
        <Empty ready={ready}>No trips saved.</Empty>
      )}
    </section>
  )
}

export default function Calendar({ go }) {
  const { data, now } = useStore()
  const [picked, setPicked] = useState(null)
  const [shown, setShown] = useState(() => Object.keys(TYPES))
  const day = picked || now
  const month = day.slice(0, 7)
  const evs = events(data, now).filter((e) => shown.includes(e.type))
  const blanks = (toDate(`${month}-01`).getDay() + 6) % 7
  const [slide, setSlide] = useState(0)
  const move = (n) => {
    setSlide(n)
    const m = addMonths(month, n)
    setPicked(m === now.slice(0, 7) ? null : `${m}-01`)
  }
  const swipe = useSwipe(move)
  const toggle = (k) => setShown((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))

  return (
    <div className="grid gap-8">
      <div className="grid gap-7 md:grid-cols-[1.6fr_1fr]">
        <section className="min-w-0">
          <Heading title={<h1 className="text-[clamp(24px,5vw,34px)]">{fmtMonth(month)}</h1>}>
            <div className="flex gap-2">
              <Button onClick={() => move(-1)} aria-label="Previous month">Back</Button>
              <Button onClick={() => move(1)} aria-label="Next month">Next</Button>
            </div>
          </Heading>
          <div className="mb-3.5 flex flex-wrap gap-2">
            {Object.entries(TYPES).map(([k, t]) => (
              <button key={k} aria-pressed={shown.includes(k)} onClick={() => toggle(k)} className={`tone-${k} min-h-11 rounded-full bg-soft px-3.5 font-semibold aria-pressed:bg-(--c) aria-pressed:text-(--t)`}>
                {t}
              </button>
            ))}
          </div>
          <div key={month} className={`grid touch-pan-y grid-cols-7 gap-1 slide-${slide}`} {...swipe}>
            {WEEK.map((d) => <span key={d} className="text-center text-sm text-mute">{d}</span>)}
            {blanks > 0 && <span style={{ gridColumn: `span ${blanks}` }} />}
            {Array.from({ length: daysInMonth(month) }, (_, i) => {
              const d = `${month}-${String(i + 1).padStart(2, '0')}`
              const items = eventsOn(evs, d)
              const colour = d === now ? 'bg-daily text-on' : HOLIDAYS[d] ? 'bg-holiday' : 'bg-soft'
              return (
                <button
                  key={d}
                  onClick={() => setPicked(d)}
                  aria-pressed={d === day}
                  aria-label={`${fmtFull(d)}${HOLIDAYS[d] ? `, ${HOLIDAYS[d]}` : ''}, ${items.length} item${items.length === 1 ? '' : 's'}`}
                  className={`flex min-h-[clamp(54px,9vw,84px)] flex-col gap-1 rounded-xl p-1.5 text-left aria-pressed:ring-3 aria-pressed:ring-ink ${colour}`}
                >
                  {i + 1}
                  {items.slice(0, 3).map((e, n) => <span key={n} className={`tone-${e.type} h-1.5 rounded-full bg-(--c) ${d === now ? 'ring-1 ring-on/50' : ''}`} />)}
                </button>
              )
            })}
          </div>
          <p className="mt-2.5 text-sm text-mute">Tinted days are Tamil Nadu government holidays. Check them against your college calendar.</p>
        </section>
        <DayDetail day={day} items={eventsOn(evs, day)} go={go} />
      </div>
      <Trips />
    </div>
  )
}
