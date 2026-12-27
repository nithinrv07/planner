import { expect, test, vi } from 'vitest'
import { deliver } from '../server/deliver.js'
import { isPushService } from '../server/push.js'
import { reminders } from '../src/lib/reminders.js'

const IST = (s) => Date.parse(`${s}:00+05:30`)
const data = (o) => ({ tasks: {}, projects: {}, trips: {}, ...o })
// All alerts in a long window, as "Indian time | title"
const all = (d, from = '2026-12-01T00:00', to = '2027-03-01T00:00') =>
  reminders(data(d), IST(from), IST(to)).map((r) => `${new Date(r.at + 5.5 * 36e5).toISOString().slice(0, 16)} | ${r.title}`)

test('hackathon stages: 7, 3 and 1 day, then 3 hours before', () => {
  const p = { name: 'H', kind: 'hackathon', status: 'registered', dates: [{ label: 'Submission', date: '2027-01-08', time: '17:00' }] }
  expect(all({ projects: { p } })).toEqual(['2027-01-01T09:00', '2027-01-05T09:00', '2027-01-07T09:00', '2027-01-08T14:00'].map((t) => `${t} | H: Submission`))
  const noTime = { ...p, dates: [{ label: 'Final', date: '2027-01-08' }] }
  expect(all({ projects: { p: noTime } }).at(-1)).toBe('2027-01-08T20:59 | H: Final')
})
test('finished stages and finished projects stay quiet', () => {
  const dates = [{ label: 'Registration closes', date: '2027-01-08' }, { label: 'Submission', date: '2027-01-20' }]
  const h = (status) => all({ projects: { p: { name: 'H', kind: 'hackathon', status, dates } } }).length
  expect([h('found'), h('registered'), h('submitted'), h('done')]).toEqual([8, 4, 0, 0])
})
test('other projects and academics', () => {
  expect(all({ projects: { p: { name: 'P', kind: 'college', status: 'active', dates: [{ label: 'Deadline', date: '2027-01-08' }] } } })).toHaveLength(3)
  expect(all({ tasks: { t: { title: 'Exam', type: 'academic', date: '2027-01-08' } } })).toEqual(['2027-01-01T09:00 | Exam', '2027-01-07T09:00 | Exam'])
})
test('internship: every Friday, and two weeks before it ends', () => {
  const p = { name: 'I', kind: 'internship', status: 'active', dates: [{ label: 'End', date: '2027-01-20' }] }
  expect(all({ projects: { p } }, '2027-01-01T00:00', '2027-01-09T00:00')).toEqual(['2027-01-01T18:00 | I: weekly update', '2027-01-06T09:00 | I ends in 2 weeks', '2027-01-08T18:00 | I: weekly update'])
})
test('tickets: the evening before, then 7:45 am, only while still to book', () => {
  const t = { name: 'Pongal', travel: '2027-03-02', status: 'book' }
  expect(all({ trips: { t } })).toEqual(['2026-12-31T19:00 | Pongal: booking opens tomorrow at 8 am', '2027-01-01T07:45 | Pongal: booking opens in 15 minutes'])
  expect(all({ trips: { t: { ...t, status: 'conf' } } })).toEqual([])
})
test('daily tasks ring at their time in India, across midnight', () => {
  const t = { title: 'Water', type: 'daily', repeat: 'daily', date: '2026-12-01', time: '00:05', last: '2026-12-31' }
  expect(all({ tasks: { t } }, '2026-12-31T23:40', '2027-01-01T00:10')).toEqual(['2027-01-01T00:05 | Water'])
  expect(all({ tasks: { t: { ...t, last: '2027-01-01' } } }, '2026-12-31T23:40', '2027-01-01T00:10')).toEqual([])
  expect(all({ tasks: { t: { ...t, time: '' } } })).toEqual([])
})
test('back to back runs send each alert once', () => {
  const d = data({ tasks: { t: { title: 'x', type: 'daily', date: '2027-01-01', time: '10:00' } } })
  expect(reminders(d, IST('2027-01-01T09:55'), IST('2027-01-01T10:00'))).toHaveLength(1)
  expect(reminders(d, IST('2027-01-01T10:00'), IST('2027-01-01T10:05'))).toHaveLength(0)
})

test('delivery: skips claimed alerts, drops dead devices, retries failures', async () => {
  const task = (id) => ({ collection: 'tasks', id, data: { title: id, type: 'daily', date: '2027-01-01', time: '10:00' } })
  const rpc = vi.fn(async (name, a) =>
    name === 'reminder_data' ? [{ user_id: 'u', docs: ['a', 'b', 'c'].map(task), subs: [{ endpoint: 'dead' }, { endpoint: 'ok' }] }] : name === 'claim_reminders' ? a.p_keys.slice(1) : null)
  const send = vi.fn(async (s, m) => (s.endpoint === 'dead' ? 'gone' : m.title === 'b' ? 'failed' : 'sent'))
  expect(await deliver({ rpc, send, now: IST('2027-01-01T10:01') })).toBe(1)
  expect(send).toHaveBeenCalledTimes(3)
  expect(rpc).toHaveBeenLastCalledWith('finish_reminders', { p_user: 'u', p_retry: [`task/b@${IST('2027-01-01T10:00')}`], p_gone: ['dead'] })
})
test('only real push services are contacted', () => {
  expect(isPushService('https://fcm.googleapis.com/fcm/send/x')).toBe(true)
  expect(isPushService('https://web.push.apple.com/x')).toBe(true)
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://evilgoogle.com/', 'https://169.254.169.254/', 'x']) expect(isPushService(bad)).toBe(false)
})
