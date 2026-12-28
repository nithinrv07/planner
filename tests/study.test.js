import { expect, test } from 'vitest'
import { calendarFeed } from '../server/calendar.js'
import { classesOn, duration, results, resumeText, studyPlan } from '../src/lib/calc.js'
import { digests } from '../src/lib/reminders.js'
import { emptyDocs } from '../src/lib/state.js'

const data = (o) => ({ ...emptyDocs(), ...o })
const IST = (s) => Date.parse(`${s}:00+05:30`)
const units = (n, p, d = '') => Array.from({ length: n }, (_, i) => ({ t: `${p}${i + 1}`, d }))
const exam = (title, date, u) => ({ title, type: 'academic', date, units: u })
const shape = (plan) => plan.map((p) => `${p.day.slice(5)} ${p.items.map((u) => u.t).join(' ')}`)

test('classes: in order, with free time, none on holidays or after the last day', () => {
  const c = { b: { day: '1', start: '11:00', end: '11:50', name: 'B' }, a: { day: '1', start: '09:00', end: '09:50', name: 'A' }, t: { day: '2', start: '09:00', end: '10:00', name: 'T' } }
  expect(classesOn(data({ classes: c }), '2027-01-04').map((x) => [x.name, x.free])).toEqual([['A', 70], ['B', 0]])
  expect(classesOn(data({ classes: c }), '2027-01-26')).toEqual([])
  expect(classesOn(data({ classes: c, settings: { timetable: { until: '2027-01-03' } } }), '2027-01-04')).toEqual([])
  expect(duration(70)).toBe('1 h 10 min')
})

test('study plan: even, nearest exam first, always finished before the exam', () => {
  expect(shape(studyPlan(data({ tasks: { a: exam('IA', '2027-01-05', units(4, 'a')) } }), '2027-01-01'))).toEqual(['01-01 a1', '01-02 a2', '01-03 a3', '01-04 a4'])
  const d = data({ tasks: { b: exam('End', '2027-01-20', units(5, 'b')), a: exam('IA', '2027-01-03', units(5, 'a')), x: { title: 'Fest', type: 'academic', date: '2027-01-02' } } })
  const plan = studyPlan(d, '2027-01-01')
  expect(plan.flatMap((p) => p.items).map((u) => u.t).join('')).toBe('a1a2a3a4a5b1b2b3b4b5')
  for (const p of plan) for (const u of p.items) expect(p.day < u.exam.date).toBe(true)
  expect(shape(studyPlan(data({ tasks: { a: exam('IA', '2027-01-01', units(3, 'a')) } }), '2027-01-01'))).toEqual(['01-01 a1 a2 a3'])
  expect(studyPlan(data({}), '2027-01-01')).toEqual([])
})
test('study plan: ticking today does not pull tomorrow forward, missing a day adjusts', () => {
  const a = units(4, 'a')
  a[0].d = '2027-01-01'
  const d = data({ tasks: { a: exam('IA', '2027-01-05', a) } })
  expect(shape(studyPlan(d, '2027-01-01'))).toEqual(['01-01 a1', '01-02 a2', '01-03 a3', '01-04 a4'])
  expect(shape(studyPlan(d, '2027-01-03'))).toEqual(['01-03 a2 a3', '01-04 a4'])
})

test('results and resume text', () => {
  const p = (o) => ({ kind: 'hackathon', status: 'done', name: 'H', updated: '2026-11-01', ...o })
  const d = data({ projects: { a: p({ result: 'won', award: 'First prize', resultDate: '2026-12-05', certificate: 'https://c.example.com' }), b: p({ name: 'B', result: 'no' }), c: p({ name: 'C', kind: 'college' }), d: p({ name: 'D', result: 'shortlisted' }) } })
  expect(results(d).map((x) => x.id)).toEqual(['a', 'b', 'd'])
  expect(resumeText(d)).toBe('H: First prize (Dec 2026), https://c.example.com\nD: Shortlisted (Nov 2026)')
})

const contest = (name, o) => ({ name, link: '', sent: '2027-01-01', deadline: '', event: '', state: 'new', ...o })
test('morning summary: at the chosen time, once a day, and can be off', () => {
  const d = data({
    tasks: { t: { title: 'Buy pens', type: 'daily', date: '2027-01-04' }, e: exam('IA Maths', '2027-01-06', units(2, 'Unit ')) },
    classes: { c: { day: '1', start: '08:30', end: '09:20', name: 'A' } }, settings: { main: { budget: 2800 } },
  })
  const [m, ...rest] = digests(d, IST('2027-01-04T07:00'), IST('2027-01-04T07:30'))
  expect(rest).toEqual([])
  expect(m).toMatchObject({ key: 'morning/2027-01-04', title: '1 thing to do today', body: 'Buy pens\n1 class, first at 8:30 am\nStudy: Unit 1\nNext: IA Maths, in 2 days\nSafe to spend: ₹100' })
  const at = (morning, from, to) => digests({ ...d, settings: { alerts: { morning } } }, IST(from), IST(to)).length
  expect([at('06:15', '2027-01-04T06:10', '2027-01-04T06:15'), at('06:15', '2027-01-04T07:00', '2027-01-04T08:00'), at('', '2027-01-04T00:00', '2027-01-04T23:00')]).toEqual([1, 0, 0])
})
test('contests: one alert for a batch, one before they close, none when turned off', () => {
  const found = IST('2027-01-04T12:02')
  const d = data({ settings: { alerts: { morning: '' } }, checkout: { a: contest('A', { found }), b: contest('B', { found: found + 60e3 }), c: contest('C', { deadline: '2027-01-06' }), s: contest('S', { found, state: 'skipped' }) } })
  expect(digests(d, IST('2027-01-04T11:50'), IST('2027-01-04T12:10'))).toEqual([])
  expect(digests(d, IST('2027-01-04T12:10'), IST('2027-01-04T12:15'))).toMatchObject([{ title: '2 new contests to check out', tab: 'checkout' }])
  expect(digests(d, IST('2027-01-04T08:55'), IST('2027-01-04T09:00'))).toMatchObject([{ title: 'C: registration closes in 2 days' }])
  d.settings.alerts.contests = false
  expect(digests(d, IST('2027-01-04T08:00'), IST('2027-01-04T13:00'))).toEqual([])
})

test('calendar feed', () => {
  const feed = calendarFeed(data({
    tasks: { t: { title: 'Call, then; go', type: 'daily', date: '2027-01-05', time: '09:30' }, e: { title: 'நீண்ட '.repeat(12), type: 'academic', date: '2027-01-08', end: '2027-01-10' }, old: { title: 'Old', type: 'daily', date: '2026-10-01' } },
  }), '2027-01-04')
  expect(feed).toContain('SUMMARY:Call\\, then\\; go\r\nDTSTART:20270105T040000Z\r\nDTEND:20270105T043000Z')
  expect(feed).toContain('DTSTART;VALUE=DATE:20270108\r\nDTEND;VALUE=DATE:20270111')
  expect(feed).not.toContain('Old')
  for (const line of feed.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(2)
})
