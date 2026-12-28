import { expect, test } from 'vitest'
import { deadlineOf, doNext, findLoop, projectNumbers, projectTasks, statusFromChecklist, taskProgress, confirmTask, unconfirmTask, startTask, hours, waitsFor, dueOf, statusOf } from '../src/lib/progress.js'

const NOW = '2027-01-10'
const items = (found, total, kind = 'code') => Array.from({ length: total }, (_, i) => ({ t: `item ${i + 1}`, kind, found: i < found }))
let n = 0
const task = (o) => ({ id: `t${++n}`, title: `Task ${n}`, type: 'project', project: 'p', code: true, status: 'not_started', ...o })
const doneTask = (o) => task({ status: 'verified', effort: 10, ...o })
const numbers = (tasks, project = {}) => projectNumbers(project, tasks, NOW)

test('the example in the plan: 56%, 22 hours left, 0.8, At risk', () => {
  const milestones = [{ id: 's', name: 'Setup', due: '2027-01-05' }, { id: 'l', name: 'Login', due: '2027-01-08' }, { id: 'r', name: 'Records' }, { id: 'z', name: 'Launch', due: '2027-01-20' }]
  const half = { status: 'in_progress', checklist: items(5, 8), milestone: 'r' } // 80% x 5/8 = 50%
  const r = numbers(
    [
      doneTask({ milestone: 's' }), task({ milestone: 'l', effort: 10, status: 'code_complete' }),
      task({ ...half, effort: 15, due: NOW }), task({ ...half, effort: 5, due: '2027-01-15' }),
      task({ milestone: 'z', effort: 10 }),
    ],
    { milestones, dates: [{ label: 'Deadline', date: '2027-01-20' }] },
  )
  expect(r).toMatchObject({ total: 50, percent: 56, health: 'at_risk', plannedPercent: 70, estimated: false, deadline: '2027-01-20' })
  expect(r.earned).toBeCloseTo(28)
  expect(r.left).toBeCloseTo(22)
  expect(r.score).toBeCloseTo(0.8)
  expect(r.milestones.map((m) => m.percent)).toEqual([100, 80, 50, 0])
})

test('progress of one task', () => {
  const p = (o) => taskProgress(task(o))
  expect(p({})).toBe(0)
  expect(p({ status: 'in_progress', checklist: items(1, 4) })).toBeCloseTo(0.2)
  expect(p({ status: 'in_progress', checklist: items(4, 4) })).toBe(0.8)
  expect(p({ status: 'in_progress' })).toBe(0)
  expect(p({ status: 'in_progress', code: false })).toBe(0.5)
  expect(p({ status: 'code_complete' })).toBe(0.8)
  expect(p({ status: 'verified' })).toBe(1)
  expect(taskProgress({ title: 'an older task', done: true })).toBe(1)
})

test('status from the checklist: only passing tests can verify', () => {
  const both = [...items(2, 2), ...items(1, 1, 'test')]
  expect(statusFromChecklist([], true)).toBe('not_started')
  expect(statusFromChecklist(items(0, 3))).toBe('not_started')
  expect(statusFromChecklist(items(1, 3), true)).toBe('in_progress')
  expect(statusFromChecklist(items(3, 3), true)).toBe('code_complete') // no test item
  expect(statusFromChecklist([...items(2, 2), ...items(0, 1, 'test')], true)).toBe('code_complete')
  expect(statusFromChecklist(both, false)).toBe('code_complete')
  expect(statusFromChecklist(both, true)).toBe('verified')
  expect(statusFromChecklist(items(1, 1, 'test'))).toBe('in_progress')
})

test('no tasks, nothing due, missing effort and dropped tasks', () => {
  expect(numbers([])).toMatchObject({ total: 0, percent: 0, left: 0, score: null, health: null })
  expect(numbers([task({ effort: 5, due: '2027-01-11' })])).toMatchObject({ score: null, health: 'on_track' })
  expect(numbers([task({}), doneTask({ effort: 6 })])).toMatchObject({ total: 8, percent: 75, left: 2, estimated: true })
  expect(numbers([doneTask({}), task({ effort: 90, due: '2027-01-01', dropped: '2027-01-09' })])).toMatchObject({ total: 10, percent: 100, health: 'on_track' })
  const data = { tasks: { a: { project: 'p' }, b: { project: 'q' }, c: { title: 'daily' }, d: { project: 'p', dropped: NOW } } }
  expect(projectTasks(data, 'p').map((t) => t.id)).toEqual(['a'])
})

test('deadline: passed is behind until all is finished, the day itself is not passed', () => {
  const by = (date) => ({ dates: [{ label: 'Start', date: '2026-12-01' }, { label: 'Final submission', date }] })
  const open = [doneTask({ due: NOW }), task({ effort: 1 })]
  expect(numbers(open, by('2027-01-09')).health).toBe('behind')
  expect(numbers(open, by(NOW)).health).toBe('on_track')
  expect(numbers([doneTask({})], by('2027-01-09')).health).toBe('on_track')
  expect(deadlineOf({ dates: [{ label: 'Meeting', date: NOW }] })).toBe('')
})

test('health limits use the unrounded score', () => {
  const health = (earned) => numbers([doneTask({ effort: earned }), task({ effort: 1000 - earned, due: NOW }), task({ effort: earned, due: NOW })]).health
  expect([900, 899, 700, 699].map(health)).toEqual(['on_track', 'at_risk', 'at_risk', 'behind'])
  // 0.8 x 7/8 is a little under 0.7 in decimal arithmetic, but it is 0.7.
  expect(numbers([task({ effort: 3, due: NOW, status: 'in_progress', checklist: items(7, 8) })]).health).toBe('at_risk')
})

test('100% is shown only when all is finished', () => {
  expect(numbers([doneTask({ effort: 999 }), task({ effort: 1 })]).percent).toBe(99)
  expect(numbers([doneTask({ effort: 0.1 }), doneTask({ effort: 0.2 }), doneTask({ effort: 0.7 })])).toMatchObject({ percent: 100, left: 0 })
})

const order = (tasks, count) => doNext(tasks, NOW, count).map((x) => x.task.id)
test('Do Next: urgent, then unblocks most, then furthest along, then smallest', () => {
  const t = (id, o) => task({ id, effort: 4, ...o })
  const all = [
    t('small', { effort: 1 }), t('big'), t('further', { status: 'in_progress', checklist: items(1, 2) }),
    t('opens2'), t('w1', { after: ['opens2'] }), t('w2', { after: ['opens2'] }),
    t('due3', { due: '2027-01-13' }), t('late', { due: '2027-01-02' }), t('due4', { due: '2027-01-14', effort: 9 }),
  ]
  expect(order(all, 20)).toEqual(['late', 'due3', 'opens2', 'further', 'small', 'big', 'due4'])
  expect(order(all)).toHaveLength(3)
})

test('Do Next: leaves out finished, dropped, blocked and waiting tasks', () => {
  const t = (id, o) => task({ id, ...o })
  expect(order([
    t('v', { status: 'verified' }), t('d', { dropped: NOW }), t('b', { blocked: true }),
    t('waits', { after: ['b'] }), t('halfway', { status: 'in_progress' }), t('waits2', { after: ['halfway'] }),
    t('cc', { status: 'code_complete' }), t('free', { after: ['cc', 'v', 'd', 'deleted'] }),
  ], 20).sort()).toEqual(['cc', 'free', 'halfway'])
})

test('Do Next: names the exact missing thing', () => {
  const step = (o) => doNext([task({ title: 'Login', ...o })], NOW)[0].step
  const list = [{ t: 'Write a login test', kind: 'test' }, { t: 'Login form', kind: 'code', found: true }, { t: 'Add error handling for a wrong password', kind: 'code' }]
  expect(step({ status: 'in_progress', checklist: list })).toBe('Add error handling for a wrong password')
  expect(step({ status: 'code_complete', checklist: list.slice(0, 2) })).toBe('Write a login test')
  expect(step({ status: 'code_complete', checklist: items(2, 2) })).toBe('Test it and confirm it works: Login')
  expect(step({ code: false })).toBe('Login')
})

test('tasks that wait for each other in a circle are found', () => {
  const t = (id, ...after) => ({ id, after })
  expect(findLoop([t('a'), t('b', 'a'), t('c', 'a', 'b'), t('d', 'gone')])).toBe(null)
  expect(findLoop([t('a', 'a')])).toEqual(['a'])
  expect(findLoop([t('x', 'a'), t('a', 'b'), t('b', 'c'), t('c', 'a')])).toEqual(['a', 'b', 'c'])
})

test('your own word finishes a task, and taking it back returns to what the checklist proves', () => {
  const code = { id: 'a', status: 'not_started', checklist: [{ t: 'x', kind: 'code', found: true }, { t: 'y', kind: 'code', found: false }] }
  const said = { ...code, ...confirmTask('2027-01-04') }
  expect([taskProgress(said), said.confirmed]).toEqual([1, '2027-01-04'])
  expect(taskProgress({ ...said, ...unconfirmTask(said) })).toBeCloseTo(0.4)
  const slides = { id: 'b', code: false, status: 'not_started' }
  expect(taskProgress({ ...slides, ...startTask() })).toBe(0.5)
  expect(statusOf({ ...slides, ...unconfirmTask(slides) })).toBe('in_progress')
})
test('texts and dates of a task', () => {
  expect([0, 0.2, 0.5, 1, 1.25, 22].map(hours)).toEqual(['0 h', '12 min', '30 min', '1 h', '1.3 h', '22 h'])
  const p = { milestones: [{ id: 'm', due: '2027-01-08' }] }
  expect([dueOf(p, { milestone: 'm' }), dueOf(p, { milestone: 'm', due: '2027-01-05' }), dueOf(p, {})]).toEqual(['2027-01-08', '2027-01-05', undefined])
  const tasks = [{ id: 'a' }, { id: 'b', status: 'code_complete' }, { id: 'c', dropped: '2027-01-01' }]
  expect(waitsFor({ after: ['a', 'b', 'c', 'gone'] }, tasks)).toEqual([tasks[0]])
})
