import { useCallback, useEffect, useRef, useState } from 'react'
import { list } from '../lib/calc.js'
import { addDays, fmtFull, isDate } from '../lib/dates.js'
import { useStore } from '../lib/store.jsx'
import { Mic, canSpeak } from './Mic.jsx'
import { Button, Item, List } from './ui.jsx'

// Unsaved words are also kept on this device, so a closed tab or lost signal cannot eat them.
const draftKey = (day) => `planner:draft:${day}`

function Entry({ day }) {
  const { data, save, ready } = useStore()
  const [draft, setDraft] = useState(() => localStorage.getItem(draftKey(day)))
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState(false) // stays small until it is tapped
  const latest = useRef(draft)
  const timer = useRef()

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const text = latest.current
    if (text === null) return
    const ok = await save('diary', day, { text, updated: new Date().toISOString() })
    if (ok && latest.current === text) {
      latest.current = null
      setDraft(null)
      if (localStorage.getItem(draftKey(day)) === text) localStorage.removeItem(draftKey(day))
    }
    setStatus(ok ? 'Saved' : 'Not saved yet. Your words are kept on this device')
  }, [day, save])

  useEffect(() => {
    if (ready) flush() // sends words left over from last time
    return () => void flush()
  }, [flush, ready])

  const text = draft ?? data.diary[day]?.text ?? ''
  const write = (value) => {
    latest.current = value
    setDraft(value)
    localStorage.setItem(draftKey(day), value)
    setStatus('Saving')
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 900)
  }
  const speak = (words) => write(`${(latest.current ?? text).trimEnd()} ${words}`.trim())

  return (
    <>
      <textarea
        className={`field resize-y border-transparent text-[17px] [field-sizing:content] ${open ? 'min-h-44' : 'max-h-36 min-h-14'}`}
        aria-label="Diary entry"
        placeholder="What did you do today? Tamil, English or both."
        value={text}
        disabled={!ready}
        onChange={(e) => write(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={flush}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm text-mute">
        <span role="status">{status}</span>
        {canSpeak ? <Mic label="diary entry" onText={speak} /> : <span>On a phone, use the mic on your keyboard to speak.</span>}
      </div>
    </>
  )
}

export function Diary() {
  const { data, now } = useStore()
  const [picked, setPicked] = useState(null) // null follows today, even past midnight
  const [q, setQ] = useState('')
  const day = picked || now
  const go = (d) => setPicked(d >= now ? null : d)
  const find = q.trim().toLowerCase()
  const past = list(data.diary)
    .filter((d) => d.text && isDate(d.id) && (!find || d.text.toLowerCase().includes(find)))
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, 30)

  return (
    <section className="rounded-[28px] bg-diary p-5.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2>{day === now ? "Today's diary" : fmtFull(day)}</h2>
        <div className="flex gap-2">
          <Button look="card" onClick={() => go(addDays(day, -1))} aria-label="Previous day">Back</Button>
          <Button look="card" onClick={() => go(addDays(day, 1))} disabled={day >= now} aria-label="Next day">Next</Button>
        </div>
      </div>
      <Entry key={day} day={day} />
      <details>
        <summary className="min-h-11 py-2.5 font-semibold">Past entries</summary>
        <input type="search" className="field mb-2" aria-label="Search diary" placeholder="Search your diary" value={q} onChange={(e) => setQ(e.target.value)} />
        {past.length ? (
          <List>
            {past.map((d) => (
              <Item key={d.id}>
                <div className="min-w-0 flex-1">
                  <strong className="font-semibold">{fmtFull(d.id)}</strong>
                  <p className="line-clamp-3 wrap-anywhere">{d.text}</p>
                </div>
                <Button look="card" onClick={() => go(d.id)} aria-label={`Open ${fmtFull(d.id)}`}>Open</Button>
              </Item>
            ))}
          </List>
        ) : (
          <p className="py-2 text-mute">{find ? 'No entry matches that search.' : 'Saved entries will appear here.'}</p>
        )}
      </details>
    </section>
  )
}
