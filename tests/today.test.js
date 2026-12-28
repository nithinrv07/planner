import { expect, test } from 'vitest'
import { applyResults } from '../server/check.js'
import { calendarFeed } from '../server/calendar.js'
import { attention, clashNotes, clashes, events, todayTasks } from '../src/lib/calc.js'
import { finishAll, inToday, openIn, isTicked, planFor, projectNumbers, statusOf, taskProgress, tickTask, todayText, undoOf } from '../src/lib/progress.js'
import { morningText, reminders } from '../src/lib/reminders.js'

const NOW = '2027-01-04'
const items = (...found) => found.map((f, i) => ({ t: `item ${i + 1}`, kind: 'code', found: f }))
const task = (o) => ({ project: 'p', type: 'project', title: 'Login', status: 'not_started', code: true, date: '', due: '', milestone: '', effort: 4, checklist: items(false, false), done: false, ...o })
const project = (o) => ({ name: 'Clinic', kind: 'college', status: 'active', dates: [], milestones: [], ...o })
const data = (tasks, p, more) => ({ tasks, projects: { p: project(p) }, ideas: {}, trips: {}, spends: {}, settings: {}, classes: {}, checkout: {}, ...more })
const ids = (rows) => rows.map((t) => t.id)
const day = (d, now = NOW) => { const { rows, carried } = todayTasks(d, now); return [ids(rows), ids(carried)] }

test('+ Today shows the same task, and a tick there is its status everywhere', () => {
  const d = data({ t: task(), other: task() })
  expect(day(d)).toEqual([[], []])
  Object.assign(d.tasks.t, planFor(d.tasks.t, NOW))
  expect(day(d)).toEqual([['t'], []])
  expect(Object.keys(d.tasks)).toHaveLength(2)

  Object.assign(d.tasks.t, tickTask(d.tasks.t, NOW))
  expect(d.tasks.t).toMatchObject({ status: 'code_complete', said: NOW, done: false })
  expect([isTicked(d.tasks.t), taskProgress(d.tasks.t)]).toEqual([true, 0.8])
  expect(projectNumbers(d.projects.p, Object.values(d.tasks), NOW).percent).toBe(40)
  expect(day(d)).toEqual([['t'], []]) // still listed, ticked
  expect(day(d, '2027-01-05')).toEqual([[], []])

  Object.assign(d.tasks.t, tickTask(d.tasks.t, NOW))
  expect([statusOf(d.tasks.t), d.tasks.t.said, isTicked(d.tasks.t)]).toEqual(['not_started', '', false])
})
test('a tick on work outside the code finishes it, and taking it back leaves no progress behind', () => {
  const t = task({ code: false, checklist: [], date: NOW })
  const ticked = { ...t, ...tickTask(t, NOW) }
  expect(taskProgress(ticked)).toBe(1)
  expect(taskProgress({ ...ticked, ...tickTask(ticked, NOW) })).toBe(0)
  const begun = { ...ticked, began: NOW }
  expect(taskProgress({ ...begun, ...tickTask(begun, NOW) })).toBe(0.5)
  expect({ ...ticked, ...undoOf(t, tickTask(t, NOW)) }).toMatchObject({ status: 'not_started', confirmed: '' })
})
test('a built task is put in Today to be tested, and only testing it ticks it', () => {
  const t = task({ status: 'code_complete', checklist: items(true, true) })
  const planned = { ...t, ...planFor(t, NOW) }
  expect([isTicked(planned), inToday(planned, NOW), todayText(planned)]).toEqual([false, true, 'Test it: Login'])
  const tested = { ...planned, ...tickTask(planned, NOW) }
  expect(tested).toMatchObject({ status: 'verified', confirmed: NOW })
  expect({ ...tested, ...tickTask(tested, NOW) }).toMatchObject({ status: 'code_complete', confirmed: '' })
})
test('Done on a milestone confirms its open tasks only, and a check does not take that back', () => {
  const tasks = [task({ id: 'a', milestone: 'm', status: 'code_complete', testing: true, date: NOW }), task({ id: 'b', milestone: 'm', blocked: true, blockedWhy: 'x' }), task({ id: 'c', milestone: 'm', status: 'verified', confirmed: '2027-01-01' }), task({ id: 'd', milestone: 'n' }), task({ id: 'e', milestone: 'm', dropped: NOW })]
  const saved = finishAll(openIn(tasks, 'm'), NOW)
  expect(saved.map((x) => [x.c, x.id, x.data.status, x.data.confirmed, x.data.blocked, x.data.date, 'id' in x.data])).toEqual([['tasks', 'a', 'verified', NOW, false, NOW, false], ['tasks', 'b', 'verified', NOW, false, '', false]])
  const { tasks: after } = applyResults([{ id: 'b', ...saved[1].data }], { b: { 'item 1': { found: false }, 'item 2': { found: false } } }, { sha: 'c', passed: false })
  expect(taskProgress(after[0])).toBe(1)
})
test('the next check ticks it in Today, or keeps your tick and asks', () => {
  const run = (t, ...found) => applyResults([{ ...t, id: 't' }], { t: Object.fromEntries(found.map((f, i) => [`item ${i + 1}`, { found: f, path: 'a.js' }])) }, { sha: 'c', passed: false })
  const planned = task(planFor(task(), NOW))
  const built = run(planned, true, true)
  expect(day(data({ t: built.tasks[0] }))).toEqual([['t'], []])
  expect([isTicked(built.tasks[0]), built.tasks[0].date]).toEqual([true, NOW])
  const said = run({ ...planned, ...tickTask(planned, NOW) }, true, false)
  expect([isTicked(said.tasks[0]), said.problems[0]]).toEqual([true, { kind: 'missing', task: 't', items: ['item 2'] }])
  // Unticking what a check found is a correction, so the next check may not tick it again.
  const refused = { ...built.tasks[0], ...tickTask(built.tasks[0], NOW) }
  expect([statusOf(refused), isTicked(run(refused, true, true).tasks[0])]).toEqual(['in_progress', false])
})
test('a missed task carries over with its due date, and finishing it late still shows today', () => {
  const t = task({ date: '2027-01-02', due: '2027-01-03' })
  expect(day(data({ t }))).toEqual([[], ['t']])
  const later = { ...t, date: '2027-01-08' }
  expect([day(data({ t: later })), day(data({ t: later }), '2027-01-08'), later.due]).toEqual([[[], []], [['t'], []], '2027-01-03'])
  expect(day(data({ t: { ...t, ...tickTask(t, NOW) } }))).toEqual([['t'], []])
})
test('dropped tasks, and tasks of paused or deleted projects, are not in Today or the calendar', () => {
  const t = task({ date: NOW, due: '2027-01-09' })
  for (const d of [data({ t: { ...t, dropped: NOW } }), data({ t }, { status: 'paused' }), { ...data({ t }), projects: {} }]) {
    expect(day(d)).toEqual([[], []])
    expect(events(d, NOW)).toEqual([])
  }
})
test('calendar: planned days, due tasks and milestones, each date said once', () => {
  const p = { dates: [{ label: 'Deadline', date: '2027-01-20' }], milestones: [{ id: 'a', name: 'Setup', due: '2027-01-05' }, { id: 'b', name: 'Records', due: '2027-01-12' }, { id: 'c', name: 'Launch', due: '2027-01-20' }] }
  const d = data({
    s: task({ milestone: 'a', status: 'verified', due: '2027-01-05' }), r: task({ title: 'List', milestone: 'b', due: '2027-01-10', date: NOW }),
    same: task({ milestone: 'b', due: '2027-01-12' }), l: task({ milestone: 'c' }),
  }, p)
  expect(events(d, NOW).map((e) => `${e.date} ${e.type} ${e.title} ${e.page || ''}`.trim())).toEqual([
    '2027-01-04 daily Clinic: List plan/p/r', '2027-01-10 proj Clinic: List is due plan/p/r', '2027-01-12 proj Clinic: Records milestone plan/p', '2027-01-20 proj Clinic: Deadline',
  ])
  const feed = calendarFeed(d, NOW)
  expect([feed.match(/BEGIN:VEVENT/g).length, new Set(feed.match(/UID:.*/g)).size]).toEqual([4, 4])
})
test('alerts: milestones 3 days and 1 day before, due tasks together the day before', () => {
  const all = (d) => reminders(d, Date.parse('2027-01-01T00:00+05:30'), Date.parse('2027-02-01T00:00+05:30')).map((r) => `${new Date(r.at + 5.5 * 36e5).toISOString().slice(0, 16)} ${r.title} | ${r.body} | ${r.tab}`)
  const p = { milestones: [{ id: 'b', name: 'Records', due: '2027-01-12' }] }
  const d = data({ a: task({ title: 'A', due: '2027-01-08' }), b: task({ title: 'B', due: '2027-01-08' }), c: task({ title: 'C', due: '2027-01-09', status: 'verified' }), m: task({ milestone: 'b' }) }, p)
  expect(all(d)).toEqual([
    '2027-01-07T09:00 Clinic: 2 tasks are due tomorrow | A, B | plan/p',
    '2027-01-09T09:00 Clinic: Records | In 3 days, Tue, 12 Jan | plan/p',
    '2027-01-11T09:00 Clinic: Records | Tomorrow, Tue, 12 Jan | plan/p',
  ])
  expect(all({ ...d, projects: { p: project({ ...p, status: 'paused' }) } })).toEqual([])
  const exam = data({ e: { title: 'Maths exam', type: 'academic', date: '2027-01-21' } }, { dates: [{ label: 'Deadline', date: '2027-01-20' }] })
  expect(all(exam).find((x) => /13T09:00 Clinic/.test(x))).toContain('\nThe day before Maths exam |')
})
test('the morning summary counts project tasks until they are ticked', () => {
  const t = task({ date: NOW })
  expect(morningText(data({ t }), NOW).title).toBe('1 thing to do today')
  expect(morningText(data({ t: { ...t, ...tickTask(t, NOW) } }), NOW).title).toBe('Good morning. No tasks today')
})
test('warns about a project deadline on the day of an exam or hackathon, or the day before', () => {
  const warn = (deadline, other, more = {}) => {
    const d = data(other.title ? { x: other } : {}, { dates: [{ label: 'Deadline', date: deadline }], ...more })
    if (other.name) d.projects.h = other
    return [clashNotes(clashes(events(d, NOW), NOW), (e) => e.id === 'p')[0], attention(d, NOW).find((a) => /Clash|Tight/.test(a.title))?.title]
  }
  const exam = { title: 'Exam', type: 'academic', date: '2027-01-20', end: '2027-01-22' }
  const hack = (label) => ({ name: 'H', kind: 'hackathon', status: 'registered', dates: [{ label, date: '2027-01-20' }] })
  expect(warn('2027-01-21', exam)).toEqual(['Same day as Exam', 'Clash on Thu, 21 Jan'])
  expect(warn('2027-01-19', exam)).toEqual(['The day before Exam', 'Tight dates, Tue, 19 Jan'])
  expect(warn('2027-01-19', hack('Final'))[0]).toBe('The day before H: Final')
  for (const quiet of [warn('2027-01-18', exam), warn('2027-01-23', exam), warn('2027-01-19', hack('Registration closes')), warn('2027-01-19', { title: 'Laundry', type: 'daily', date: '2027-01-20' }), warn('2027-01-19', exam, { status: 'paused' })])
    expect(quiet).toEqual([undefined, undefined])
})
test('work on its tasks keeps a project from being called quiet', () => {
  const quiet = (t) => attention(data({ t }, { updated: '2026-12-20', dates: [] }), NOW).some((a) => /quiet/.test(a.title))
  expect([quiet(task()), quiet(task({ said: '2027-01-03' }))]).toEqual([true, false])
})
