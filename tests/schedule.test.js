import { afterEach, expect, test, vi } from 'vitest'
import { faultOfClass, faultOfExam, oldClasses, readSchedule, scheduleDocs, stateOfClass, stateOfExam } from '../src/lib/schedule.js'

const signedIn = vi.hoisted(() => vi.fn())
vi.mock('../server/db.js', () => ({ signedIn }))
const { POST } = await import('../api/schedule.js')

const NOW = '2027-01-04'
const data = {
  classes: { a: { day: '1', name: 'Maths', start: '09:00', end: '09:50', room: 'A1' }, b: { day: '2', name: 'Art', start: '09:00', end: '09:50' } },
  tasks: { e: { type: 'academic', title: 'Physics internal test', date: '2027-01-20', repeat: 'none', done: false, notes: 'mine', units: [{ t: 'Unit 1', d: '2027-01-03' }] } },
}
const cls = (o) => ({ day: '1', name: 'Maths', start: '09:00', end: '09:50', room: 'A1', ...o })
const exam = (o) => ({ title: 'Physics Internal Test', date: '2027-01-20', time: '', units: [], ...o })
let n = 0
const newId = () => `n${++n}`

test('the answer is cleaned, and unreadable times and dates stay empty', () => {
  const r = readSchedule({
    classes: [{ day: 'Monday', name: ' Data  Structures ', start: '9:00', end: '25:00', room: '' }, { day: 'Someday', name: 'X', start: '', end: '', room: '' }, { day: 'Friday', name: '' }, null],
    exams: [{ title: 'Physics', date: '2027-02-31', time: '10:00', units: ['Unit 1', ''] }, { title: 'Maths internal test', date: '2027-02-03', time: 'x', units: null }],
  })
  expect(r.classes).toEqual([{ day: '1', name: 'Data Structures', start: '09:00', end: '', room: '' }])
  expect(r.exams).toEqual([{ title: 'Physics exam', date: '', time: '10:00', units: ['Unit 1'] }, { title: 'Maths internal test', date: '2027-02-03', time: '', units: [] }])
  for (const bad of [null, [], 'x', { classes: [] }]) expect(readSchedule(bad).errors).toHaveLength(1)
})

test('each line is compared with the planner', () => {
  expect(['same', 'change', 'new']).toEqual([cls(), cls({ name: 'Physics' }), cls({ day: '3' })].map((c) => stateOfClass(data, c)))
  expect(['same', 'change', 'change', 'new']).toEqual([exam(), exam({ date: '2027-01-21' }), exam({ units: ['Unit 2'] }), exam({ title: 'Maths test' })].map((e) => stateOfExam(data, NOW, e)))
  expect(oldClasses(data, [cls()]).map((c) => c.id)).toEqual(['b'])
  expect([faultOfClass(cls()), faultOfClass(cls({ end: '' })), faultOfClass(cls({ end: '08:00' })), faultOfExam(exam()), faultOfExam(exam({ date: '' }))]).toEqual(['', 'Time missing', 'Ends before it starts', '', 'Date missing'])
})

test('a photo without rooms keeps the saved rooms', () => {
  expect(stateOfClass(data, cls({ room: '' }))).toBe('same')
  expect(scheduleDocs({ data, now: NOW, newId, classes: [cls({ name: 'Physics', room: '' })], exams: [] })[0].data.room).toBe('A1')
})

test('saving updates what is there, adds the rest and loses nothing', () => {
  const docs = scheduleDocs({ data, now: NOW, newId, classes: [cls({ name: 'Physics' }), cls({ day: '3' }), cls({ day: '3', name: 'Twice' })], exams: [exam({ date: '2027-01-22', units: ['unit 1', 'Unit 2'] }), exam({ title: 'Maths test', time: '10:00' })] })
  expect(docs.map((d) => [d.c, d.id === 'a' || d.id === 'e' ? d.id : 'new'])).toEqual([['classes', 'a'], ['classes', 'new'], ['tasks', 'e'], ['tasks', 'new']])
  expect(docs[2].data).toEqual({ ...data.tasks.e, date: '2027-01-22', units: [{ t: 'Unit 1', d: '2027-01-03' }, { t: 'Unit 2', d: '' }] })
  expect(docs[3].data).toEqual({ type: 'academic', repeat: 'none', done: false, moves: 0, title: 'Maths test', date: '2027-01-20', time: '10:00' })
})

const send = (body) => POST(new Request('http://x/api/schedule', { method: 'POST', body: JSON.stringify(body) }))
const FILE = { type: 'image/jpeg', data: 'A'.repeat(200) }
afterEach(() => vi.unstubAllGlobals())

test('the server asks only for a signed-in person and a real file', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  signedIn.mockResolvedValue(null)
  expect((await send(FILE)).status).toBe(401)
  signedIn.mockResolvedValue({})
  expect((await send({ ...FILE, type: 'text/html' })).status).toBe(415)
  expect((await send({ ...FILE, data: 'A'.repeat(4.1e6) })).status).toBe(413)
  expect((await send({ ...FILE, data: '<b>'.repeat(99) })).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

test('the file goes to the AI as a picture, and an empty answer says so', async () => {
  vi.stubEnv('AI_API_KEY', 'k')
  signedIn.mockResolvedValue({})
  const reply = (value) => vi.fn(async () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] }))
  let fetch = reply({ classes: [{ day: 'Monday', name: 'Maths', start: '09:00', end: '09:50', room: '' }], exams: [] })
  vi.stubGlobal('fetch', fetch)
  const r = await send(FILE)
  expect([r.status, (await r.json()).classes.length]).toEqual([200, 1])
  expect(JSON.parse(fetch.mock.calls[0][1].body).contents[0].parts[0]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: FILE.data } })
  fetch = reply({ classes: [], exams: [] })
  vi.stubGlobal('fetch', fetch)
  expect(await (await send(FILE)).json()).toEqual({ error: 'nothing' })
  vi.unstubAllEnvs()
})
