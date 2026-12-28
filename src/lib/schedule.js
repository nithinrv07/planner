// A class timetable or an exam schedule read from a photo or a PDF.
import { EXAM, exams as openExams, list } from './calc.js'
import { DAYS } from './constants.js'
import { iso, isDate, toDate } from './dates.js'

export const FILE_KINDS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
export const MAX_SEND = 3e6 // bytes. Vercel accepts requests up to 4.5 MB, and base64 adds a third
const MAX_ROWS = 80

const text = { type: 'string' }
export const SCHEDULE_SCHEMA = {
  type: 'object',
  required: ['classes', 'exams'],
  properties: {
    classes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['day', 'name', 'start', 'end', 'room'],
        properties: {
          day: { type: 'string', enum: Object.values(DAYS) },
          name: text,
          start: { ...text, description: '24-hour HH:MM, or empty if it cannot be read' },
          end: { ...text, description: '24-hour HH:MM, or empty if it cannot be read' },
          room: { ...text, description: 'Room, or empty' },
        },
      },
    },
    exams: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'date', 'time', 'units'],
        properties: {
          title: text,
          date: { ...text, description: 'YYYY-MM-DD, or empty if it cannot be read' },
          time: { ...text, description: '24-hour HH:MM when it starts, or empty' },
          units: { type: 'array', items: text, description: 'Units or topics to study, only if they are written' },
        },
      },
    },
  },
}

const line = (s, max = 120) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const time = (s) => {
  const t = line(s).padStart(5, '0')
  return isTime(t) ? t : ''
}
const realDate = (s) => (isDate(s) && iso(toDate(s)) === s ? s : '')
const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// Turns the answer of the AI into clean rows. What could not be read stays empty for the person to fill in.
export function readSchedule(value) {
  if (!Array.isArray(value?.classes) || !Array.isArray(value?.exams)) return { errors: ['it needs the lists classes and exams'] }
  const days = Object.entries(DAYS)
  const classes = value.classes.slice(0, MAX_ROWS).flatMap((c) => {
    const day = days.find(([, name]) => name === c?.day)?.[0]
    const name = line(c?.name)
    return day && name ? [{ day, name, start: time(c.start), end: time(c.end), room: line(c.room, 40) }] : []
  })
  const exams = value.exams.slice(0, MAX_ROWS).flatMap((e) => {
    const title = line(e?.title)
    const units = (Array.isArray(e?.units) ? e.units : []).map((u) => line(u)).filter(Boolean).slice(0, 30)
    return title ? [{ title: EXAM.test(title) ? title : `${title} exam`, date: realDate(e.date), time: time(e.time), units }] : []
  })
  return { errors: [], classes, exams }
}

const classAt = (data, c) => list(data.classes).find((o) => String(o.day) === String(c.day) && o.start === c.start)
const examLike = (data, now, e) => openExams(data, now).find((o) => same(o.title, e.title))

// 'new', 'change' or 'same', compared with what is in the planner
export function stateOfClass(data, c) {
  const old = classAt(data, c)
  return !old ? 'new' : old.name === c.name && old.end === c.end && (!c.room || (old.room || '') === c.room) ? 'same' : 'change'
}
export function stateOfExam(data, now, e) {
  const old = examLike(data, now, e)
  if (!old) return 'new'
  const more = e.units.some((u) => !(old.units || []).some((x) => same(x.t, u)))
  return old.date === e.date && (!e.time || (old.time || '') === e.time) && !more ? 'same' : 'change'
}
export const faultOfClass = (c) => (!c.name.trim() ? 'Name missing' : !isTime(c.start) || !isTime(c.end) ? 'Time missing' : c.end <= c.start ? 'Ends before it starts' : '')
export const faultOfExam = (e) => (!e.title.trim() ? 'Name missing' : !realDate(e.date) ? 'Date missing' : '')

// Classes in the planner that the new timetable does not have
export const oldClasses = (data, classes) => list(data.classes).filter((o) => !classes.some((c) => String(o.day) === String(c.day) && o.start === c.start))

// What to save. A class at the same day and time, or an exam with the same name, is updated and not added twice.
export function scheduleDocs({ data, now, classes, exams, newId }) {
  const docs = new Map()
  const put = (c, id, doc) => docs.set(`${c}/${id}`, { c, id, data: doc })
  const at = new Map()
  for (const c of classes) {
    const { id: old, ...keep } = classAt(data, c) || {}
    const slot = `${c.day} ${c.start}`
    const id = old || at.get(slot) || newId()
    at.set(slot, id)
    put('classes', id, { ...keep, day: String(c.day), name: c.name.trim(), start: c.start, end: c.end, room: c.room.trim() || keep.room || '' })
  }
  for (const e of exams) {
    const { id: old, ...keep } = examLike(data, now, e) || {}
    const units = [...(keep.units || []), ...e.units.filter((u) => !(keep.units || []).some((x) => same(x.t, u))).map((t) => ({ t, d: '' }))]
    put('tasks', old || newId(), {
      ...(old ? keep : { type: 'academic', repeat: 'none', done: false, moves: 0 }),
      title: old ? keep.title : e.title.trim(), date: e.date, ...(e.time && { time: e.time }), ...(units.length && { units }),
    })
  }
  return [...docs.values()]
}
