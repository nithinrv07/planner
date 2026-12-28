import { useRef, useState } from 'react'
import { askServer } from '../lib/ask.js'
import { supabase } from '../lib/backend.js'
import { DAYS } from '../lib/constants.js'
import { fmtFull, isDate } from '../lib/dates.js'
import { clock } from '../lib/reminders.js'
import { MAX_SEND, faultOfClass, faultOfExam, oldClasses, scheduleDocs, stateOfClass, stateOfExam } from '../lib/schedule.js'
import { newId, useStore } from '../lib/store.jsx'
import { Button, List, Options, Tag } from './ui.jsx'

const ERRORS = {
  signed_out: 'You are signed out. Sign in and try again.',
  photo_kind: 'Only photos and PDF files can be read.',
  photo_big: 'That PDF is too large. Choose one below 3 MB, or take a photo of the page.',
  photo_broken: 'That file could not be opened. Try another photo, or a screenshot of it.',
  nothing: 'No timetable or exam dates were found. Try a sharper, straight photo with the whole table in it.',
  no_key: 'The AI key is missing or not accepted. Check AI_API_KEY in Vercel.',
  limit: "Google's free limit is used up for now. Try again in a while.",
  invalid: 'The AI could not read this. Try a sharper photo.',
  unavailable: 'The AI did not answer. Try again in a minute.',
}
const fault = (code) => Object.assign(new Error(code), { code })
const SIDE = 2200 // pixels. Enough for small print, and small enough to send

const base64 = (blob) =>
  new Promise((done, stop) => {
    const r = new FileReader()
    r.onload = () => done(r.result.slice(r.result.indexOf(',') + 1))
    r.onerror = () => stop(fault('photo_broken'))
    r.readAsDataURL(blob)
  })

// A photo is made smaller, which also leaves out where it was taken. A PDF is sent as it is.
async function prepare(file) {
  const head = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer())
  if (head.includes('%PDF-')) {
    if (file.size > MAX_SEND) throw fault('photo_big')
    return { type: 'application/pdf', data: await base64(file) }
  }
  if (file.type && !file.type.startsWith('image/')) throw fault('photo_kind')
  const image = await createImageBitmap(file).catch(() => { throw fault('photo_broken') })
  const scale = Math.min(1, SIDE / Math.max(image.width, image.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  for (const quality of [0.85, 0.6, 0.4]) {
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality))
    if (blob && blob.size <= MAX_SEND) return { type: 'image/jpeg', data: await base64(blob) }
  }
  throw fault('photo_broken')
}

const STATE = { new: ['New', 'proj'], change: ['Changes yours', 'daily'], same: ['Already saved', 'acad'] }
const input = 'field text-base'

// A line with something missing opens by itself, and stays open while it is filled in.
function Row({ on, toggle, name, sub, state, wrong, children }) {
  const [open, setOpen] = useState(!!wrong)
  return (
    <li className="grid gap-2 py-2">
      <div className="flex min-h-11 items-center gap-3">
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input type="checkbox" className="size-5.5 shrink-0 accent-ink" checked={on} onChange={toggle} />
          <span className="min-w-0 wrap-anywhere">
            <strong className="font-semibold">{name || 'No name'}</strong> {wrong ? <Tag tone="trip">{wrong}</Tag> : <Tag tone={STATE[state][1]}>{STATE[state][0]}</Tag>}
            <span className="block text-sm text-mute">{sub}</span>
          </span>
        </label>
        <Button look="card" aria-expanded={open} aria-label={`${open ? 'Close' : 'Edit'} ${name || 'this line'}, ${sub}`} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</Button>
      </div>
      {open && children}
    </li>
  )
}
const Small = ({ label, className = '', children }) => <label className={`grid min-w-0 gap-1 text-sm ${className}`}>{label}{children}</label>

function Review({ found, setFound, close }) {
  const { data, now, saveMany, del, notify } = useStore()
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState(false)
  const set = (kind, i, fields) => setFound((f) => ({ ...f, [kind]: f[kind].map((x, j) => (j === i ? { ...x, ...fields } : x)) }))
  const classes = found.classes.filter((c) => c.on)
  const exams = found.exams.filter((e) => e.on)
  const wrong = classes.filter(faultOfClass).length + exams.filter(faultOfExam).length
  const count = classes.length + exams.length
  const old = found.classes.length ? oldClasses(data, found.classes) : []

  async function save() {
    setBusy(true)
    const docs = scheduleDocs({ data, now, classes, exams, newId })
    const gone = remove ? old : []
    const before = [...docs.filter((d) => data[d.c][d.id]).map((d) => ({ c: d.c, id: d.id })), ...gone.map((c) => ({ c: 'classes', id: c.id }))]
      .map((d) => ({ ...d, data: (({ id: _, ...doc }) => doc)(data[d.c][d.id]) }))
    const added = docs.filter((d) => !data[d.c][d.id])
    if (await saveMany(docs)) {
      await Promise.all(gone.map((c) => del('classes', c.id)))
      notify(`${docs.length} saved`, async () => {
        if (before.length) await saveMany(before)
        await Promise.all(added.map((d) => del(d.c, d.id)))
      })
      return close()
    }
    setBusy(false)
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <p>Check every line against your paper, and correct what is wrong. Nothing is saved until you press Save.</p>
      {found.classes.length > 0 && (
        <div>
          <h3>Classes</h3>
          {Object.entries(DAYS).map(([day, dayName]) => {
            const rows = found.classes.map((c, i) => [c, i]).filter(([c]) => c.was === day)
            return rows.length > 0 && (
              <div key={day} className="mt-3">
                <h4 className="font-semibold text-mute">{dayName}</h4>
                <List>
                  {rows.map(([c, i]) => (
                    <Row key={i} on={c.on} toggle={() => set('classes', i, { on: !c.on })} name={c.name} sub={[c.start && c.end && `${clock(c.start)} to ${clock(c.end)}`, c.day !== day && DAYS[c.day], c.room].filter(Boolean).join(', ')} state={stateOfClass(data, c)} wrong={faultOfClass(c)}>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        <Small label="Subject" className="col-span-2 sm:col-span-1"><input className={input} value={c.name} onChange={(e) => set('classes', i, { name: e.target.value })} /></Small>
                        <Small label="Starts"><input type="time" className={input} value={c.start} onChange={(e) => set('classes', i, { start: e.target.value })} /></Small>
                        <Small label="Ends"><input type="time" className={input} value={c.end} onChange={(e) => set('classes', i, { end: e.target.value })} /></Small>
                        <Small label="Day"><select className={input} value={c.day} onChange={(e) => set('classes', i, { day: e.target.value })}><Options of={DAYS} /></select></Small>
                        <Small label="Room"><input className={input} value={c.room} onChange={(e) => set('classes', i, { room: e.target.value })} /></Small>
                      </div>
                    </Row>
                  ))}
                </List>
              </div>
            )
          })}
          {old.length > 0 && (
            <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" className="size-5.5 shrink-0 accent-ink" checked={remove} onChange={() => setRemove(!remove)} />
              Remove {old.length} saved {old.length === 1 ? 'class that is' : 'classes that are'} not in this timetable
            </label>
          )}
        </div>
      )}
      {found.exams.length > 0 && (
        <div>
          <h3>Exams</h3>
          <List>
            {found.exams.map((x, i) => (
              <Row key={i} on={x.on} toggle={() => set('exams', i, { on: !x.on })} name={x.title} sub={[isDate(x.date) && fmtFull(x.date), x.time && clock(x.time)].filter(Boolean).join(', ')} state={stateOfExam(data, now, x)} wrong={faultOfExam(x) || (x.date < now && 'Date is over')}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Small label="Exam" className="col-span-2 sm:col-span-1"><input className={input} value={x.title} onChange={(e) => set('exams', i, { title: e.target.value })} /></Small>
                  <Small label="Date"><input type="date" className={input} value={x.date} onChange={(e) => set('exams', i, { date: e.target.value })} /></Small>
                  <Small label="Starts (optional)"><input type="time" className={input} value={x.time} onChange={(e) => set('exams', i, { time: e.target.value })} /></Small>
                </div>
                {x.units.length > 0 && <p className="text-sm wrap-anywhere text-mute">Units: {x.units.join(', ')}</p>}
              </Row>
            ))}
          </List>
        </div>
      )}
      <div className="grid gap-2">
        <p role="status">{wrong > 0 && `Fill in or untick the ${wrong === 1 ? 'line' : `${wrong} lines`} with something missing.`}</p>
        <div className="flex flex-wrap gap-2">
          <Button look="dark" disabled={busy || !count || wrong > 0} onClick={save}>{busy ? 'Saving' : `Save ${count} ${count === 1 ? 'line' : 'lines'}`}</Button>
          <Button look="card" disabled={busy} onClick={close}>Cancel</Button>
        </div>
      </div>
    </div>
  )
}

export function FromPhoto() {
  const { data, now, ready } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [found, setFound] = useState(null)
  const file = useRef(null)
  if (!supabase) return null

  async function pick(e) {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    setBusy(true)
    setError('')
    try {
      const r = await askServer('/api/schedule', await prepare(f))
      setFound({
        classes: r.classes.map((c) => ({ ...c, was: c.day, on: stateOfClass(data, c) !== 'same' })),
        exams: r.exams.map((x) => ({ ...x, on: !(x.date && x.date < now) && stateOfExam(data, now, x) !== 'same' })),
      })
    } catch (err) {
      setError(ERRORS[err.code] || ERRORS.unavailable)
    }
    setBusy(false)
  }

  return (
    <section className="grid grid-cols-1 gap-3 rounded-[28px] bg-soft p-5.5">
      <h2>Add from a photo or PDF</h2>
      {found ? <Review found={found} setFound={setFound} close={() => setFound(null)} /> : (
        <>
          <p>Your class timetable or exam dates. You check every line before it is saved.</p>
          <Button look="dark" className="justify-self-start" disabled={busy || !ready} onClick={() => file.current.click()}>{busy ? 'Reading your file' : 'Choose a photo or PDF'}</Button>
          <p role="status" className={busy ? '' : 'sr-only'}>{busy && 'This can take up to a minute. Keep this page open.'}</p>
          <p role="alert" className="font-semibold empty:hidden">{error}</p>
          <p className="text-sm text-mute">The file is sent to Google Gemini's free service. Google may use it to improve its products, and its staff may read it. Cut out names and roll numbers first.</p>
          <input ref={file} type="file" accept="image/*,application/pdf" hidden onChange={pick} aria-label="Photo or PDF of a timetable" />
        </>
      )}
    </section>
  )
}
